import BaseRepository from '../database/BaseRepository.js';
import { plain, toBoolean, toDateOnly, pageOptions } from '../database/mapper.js';
import {
  AppUser,
  Application as ApplicationRow,
  ApplicationCounter,
  Branch,
  Property,
  Rate,
} from '../database/models/index.js';
import { Op, now, toDate, subquery, containsText, equalsIgnoreCase, literal } from '../database/sql.js';
import Application from '../models/Application.js';
import pii from '../database/pii.js';
import { ACTIVE_APPLICATION_STATUSES } from '../constants.js';

const ATTRIBUTES = [
  'applicationsId', 'applicationNumber', 'appUsersId', 'propertiesId', 'ratesId',
  'branchesId', 'loanAmount', 'tenorMonths', 'dpPercentage', 'dpSource',
  'propertyPriceSnapshot', 'interestRateSnapshot', 'monthlyInstallment',
  'monthlyIncome', 'existingInstallment', 'birthDate', 'maritalStatus', 'address',
  'employmentStatus', 'companyName', 'position', 'employmentDurationMonths',
  'statementsAccepted', 'previousApplicationsId', 'revisionDueDate',
  'status', 'submittedAt', 'decidedAt', 'updatedAt', 'approverRevisionCount',
];

// "Masih berjalan" (constants.js): termasuk APPROVED dan AKAD_SCHEDULED.
const ACTIVE_STATUSES = ACTIVE_APPLICATION_STATUSES;

// Kolom turunan untuk petugas di daftar I2 (35 §4). Subquery per baris,
// dibatasi halaman (pageSize), bukan seluruh tabel.
const LATEST_TIER_SQL = `(SELECT MAX(s.risk_tier) KEEP (DENSE_RANK LAST ORDER BY s.calculated_at, s.scores_id)
      FROM gry_scores s WHERE s.applications_id = "Application"."APPLICATIONS_ID")`;
const SUBMITTED_FOR_APPROVAL_SQL = `(SELECT MAX(h.changed_at) FROM gry_status_history h
      WHERE h.applications_id = "Application"."APPLICATIONS_ID" AND h.to_status = 'PENDING_APPROVAL'
        AND h.event IS NULL)`;
const DECIDED_BY_ROLE_SQL = `(SELECT MAX(v.actor_role) KEEP (DENSE_RANK LAST ORDER BY v.created_at, v.approvals_id)
      FROM gry_approvals v WHERE v.applications_id = "Application"."APPLICATIONS_ID"
        AND v.action = CASE WHEN "Application"."STATUS" = 'REJECTED' THEN 'REJECT' ELSE 'APPROVE' END
        AND (v.actor_role = 'APPROVER' OR "Application"."STATUS" = 'REJECTED' OR v.approved_amount IS NOT NULL))`;
const AKAD_AT_SQL = `(SELECT MAX(k.scheduled_at) FROM gry_akad_schedules k
      WHERE k.applications_id = "Application"."APPLICATIONS_ID" AND k.status IN ('ACTIVE', 'DONE'))`;
// 35 §4 propertyUnavailable: INACTIVE, atau SOLD padahal jumlah pengajuan
// "sudah disetujui" tidak sama dengan kuota (terjual lewat pengajuan lain).
// Untuk pengajuan yang belum disetujui, unit habis juga berarti tidak tersedia.
const PROPERTY_UNAVAILABLE_SQL = `(CASE
      WHEN "property"."STATUS" = 'INACTIVE' THEN 1
      WHEN "Application"."STATUS" IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED') THEN
        CASE WHEN "property"."STATUS" = 'SOLD' AND NVL("property"."UNIT_QUOTA", -1) <>
                  (SELECT COUNT(*) FROM gry_applications x WHERE x.properties_id = "property"."PROPERTIES_ID"
                     AND x.status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED'))
             THEN 1 ELSE 0 END
      WHEN "Application"."STATUS" = 'REJECTED' THEN 0
      WHEN "property"."STATUS" = 'SOLD' THEN 1
      WHEN "property"."UNIT_QUOTA" IS NOT NULL AND "property"."UNIT_QUOTA" <=
           (SELECT COUNT(*) FROM gry_applications x WHERE x.properties_id = "property"."PROPERTIES_ID"
              AND x.status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED')) THEN 1
      ELSE 0 END)`;

// Urutan yang diizinkan (I2 sort). Kunci dari query string, nilai urutan
// tetap: nilai query tidak pernah masuk ke SQL secara langsung.
const SORTS = Object.freeze({
  submittedAt: [['submittedAt', 'ASC'], ['applicationsId', 'ASC']],
  '-submittedAt': [['submittedAt', 'DESC'], ['applicationsId', 'DESC']],
  decidedAt: [['decidedAt', 'ASC NULLS LAST'], ['applicationsId', 'ASC']],
  '-decidedAt': [['decidedAt', 'DESC NULLS LAST'], ['applicationsId', 'DESC']],
  // Antrean pemutus: yang paling lama menunggu dulu.
  submittedForApprovalAt: [literal(`${SUBMITTED_FOR_APPROVAL_SQL} ASC NULLS LAST`), ['applicationsId', 'ASC']],
  '-submittedForApprovalAt': [literal(`${SUBMITTED_FOR_APPROVAL_SQL} DESC NULLS LAST`), ['applicationsId', 'DESC']],
  // Antrean Administrasi Kredit: akad terdekat dulu.
  akadScheduledAt: [literal(`${AKAD_AT_SQL} ASC NULLS LAST`), ['applicationsId', 'ASC']],
  '-akadScheduledAt': [literal(`${AKAD_AT_SQL} DESC NULLS LAST`), ['applicationsId', 'DESC']],
});

function toApplication(row) {
  const r = plain(row);
  const cipher = pii();
  return new Application({
    ...r,
    // Data pemohon yang rahasia tersimpan terenkripsi (scripts/encrypt-pii.js);
    // di sini dikembalikan ke nilai aslinya.
    monthlyIncome: cipher.decryptNumber(r.monthlyIncome),
    existingInstallment: cipher.decryptNumber(r.existingInstallment),
    birthDate: cipher.decryptDate(r.birthDate),
    maritalStatus: cipher.decrypt(r.maritalStatus ?? null),
    address: cipher.decrypt(r.address ?? null),
    companyName: cipher.decrypt(r.companyName ?? null),
    position: cipher.decrypt(r.position ?? null),
    // Kolom DATE dikirim sebagai 'YYYY-MM-DD' supaya pergeseran zona waktu
    // tidak menggesernya satu hari.
    revisionDueDate: toDateOnly(r.revisionDueDate),
    statementsAccepted: toBoolean(r.statementsAccepted) ?? false,
  });
}

/** Tahun berjalan di WIB: pengajuan 31 Des pukul 23.30 WIB tetap tahun itu. */
function currentYearWib(now = new Date()) {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).getUTCFullYear();
}

/** 'YYYY-MM-DD' -> hari berikutnya, 'YYYY-MM-DD' (kalender UTC). */
function nextDay(dateOnly) {
  const date = new Date(`${dateOnly}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

class ApplicationRepository {
  #db = new BaseRepository();
  #numberPrefix;

  /** @param {{numberPrefix: string}} options */
  constructor({ numberPrefix }) {
    this.#numberPrefix = numberPrefix;
  }

  /**
   * @param {object} [tx] wajib diisi bila dipanggil DI DALAM transaksi: tanpa
   *   itu pembacaan memakai koneksi lain dan tidak melihat perubahan yang
   *   belum di-commit, sehingga status yang kembali adalah status lama.
   */
  async findById(id, tx) {
    const row = await this.#db.run(() =>
      ApplicationRow.findByPk(id, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toApplication(row) : null;
  }

  /** Pengajuan beserta properti, produk bunga, cabang, dan pemohonnya (I3). */
  async findDetailById(id) {
    const row = await this.#db.run(() =>
      ApplicationRow.findByPk(id, {
        attributes: ATTRIBUTES,
        include: [
          { model: Property, as: 'property', attributes: ['name', 'city', 'area', 'province', 'price'], required: true },
          { model: Rate, as: 'rate', attributes: ['rateName', 'interestRate'], required: true },
          { model: AppUser, as: 'applicant', attributes: ['name', 'email', 'phone'], required: true },
          { model: Branch, as: 'branch', attributes: ['name', 'address', 'city'], required: false },
        ],
        raw: true,
        nest: true,
      })
    );
    if (!row) return null;
    const { property, rate, applicant, branch, ...r } = plain(row);

    return {
      application: toApplication(r),
      property: {
        propertiesId: r.propertiesId,
        name: property.name,
        city: property.city,
        area: property.area ?? null,
        province: property.province,
        // Harga master saat ini; snapshot ada di application.
        price: property.price,
      },
      rate: {
        ratesId: r.ratesId,
        rateName: rate.rateName,
        interestRate: rate.interestRate,
      },
      branch: r.branchesId
        ? {
            branchesId: r.branchesId,
            name: branch.name,
            address: branch.address,
            city: branch.city,
          }
        : null,
      applicant: {
        appUsersId: r.appUsersId,
        name: pii().decrypt(applicant.name ?? null),
        email: pii().decrypt(applicant.email ?? null),
        // Ditulis terenkripsi oleh service auth (format FieldCipher yang sama).
        phone: pii().decrypt(applicant.phone ?? null),
      },
    };
  }

  /**
   * @param {object} filter
   * @param {number} [filter.appUsersId] dipasang server untuk NASABAH, tidak
   *   pernah diambil dari query string pemanggil berperan NASABAH
   * @param {string[]} [filter.statuses]
   * @param {number|null} [filter.branchScope] dipasang server untuk petugas
   *   cabang: hanya cabang ini. null = petugas tanpa cabang, hasilnya kosong.
   * @param {boolean} [filter.officerView] tambah kolom khusus petugas
   */
  async search(filter, page) {
    const and = [];

    if (filter.branchScope !== undefined) {
      // Petugas tanpa cabang (data lama) tidak melihat pengajuan apa pun.
      and.push(filter.branchScope === null ? literal('1 = 0') : { branchesId: filter.branchScope });
    }
    if (filter.appUsersId) and.push({ appUsersId: filter.appUsersId });
    if (filter.statuses?.length) and.push({ status: { [Op.in]: filter.statuses } });
    if (filter.city) and.push(equalsIgnoreCase('property.CITY', filter.city));
    if (filter.branchesId) and.push({ branchesId: filter.branchesId });
    if (filter.from) and.push({ submittedAt: { [Op.gte]: toDate(filter.from) } });
    // Eksklusif di ujung atas (hari berikutnya) supaya hari terakhir ikut penuh.
    if (filter.to) and.push({ submittedAt: { [Op.lt]: toDate(nextDay(filter.to)) } });
    if (filter.q) {
      // Nomor pengajuan atau nama pemohon. Nama pemohon terenkripsi, jadi
      // dicocokkan di aplikasi lalu dikirim sebagai daftar id.
      const byName = (await this.#userIdsByName(filter.q)).slice(0, 1000);
      const byNumber = containsText('Application.APPLICATION_NUMBER', filter.q);
      and.push(byName.length ? { [Op.or]: [byNumber, { appUsersId: { [Op.in]: byName } }] } : byNumber);
    }

    const where = { [Op.and]: and };
    const join = (attributes) => [
      { model: Property, as: 'property', attributes: attributes.property, required: true },
      { model: AppUser, as: 'applicant', attributes: attributes.applicant, required: true },
      { model: Branch, as: 'branch', attributes: attributes.branch, required: false },
    ];

    const total = await this.#db.run(() =>
      ApplicationRow.count({ where, include: join({ property: [], applicant: [], branch: [] }) })
    );

    const rows = await this.#db.run(() =>
      ApplicationRow.findAll({
        attributes: [
          'applicationsId', 'applicationNumber', 'status', 'submittedAt', 'decidedAt',
          'loanAmount', 'tenorMonths', 'monthlyInstallment', 'revisionDueDate',
          subquery(
            `CASE WHEN EXISTS (SELECT 1 FROM gry_revision_requests rr
                                WHERE rr.applications_id = "Application"."APPLICATIONS_ID"
                                  AND rr.resolved_at IS NULL)
                  THEN 1 ELSE 0 END`,
            'hasRequestedDocs'
          ),
          subquery(AKAD_AT_SQL, 'akadScheduledAt'),
          ...(filter.officerView
            ? [
                'approverRevisionCount',
                subquery(LATEST_TIER_SQL, 'riskTier'),
                subquery(SUBMITTED_FOR_APPROVAL_SQL, 'submittedForApprovalAt'),
                subquery(DECIDED_BY_ROLE_SQL, 'decidedByRole'),
                subquery(PROPERTY_UNAVAILABLE_SQL, 'propertyUnavailable'),
              ]
            : []),
        ],
        include: join({
          property: ['name', 'area', 'city', 'status', 'unitQuota', 'propertiesId'],
          applicant: ['name'],
          branch: ['name'],
        }),
        where,
        order: SORTS[filter.sort] ?? SORTS['-submittedAt'],
        ...pageOptions(page),
        raw: true,
        nest: true,
      })
    );

    return {
      items: rows.map((raw) => {
        const { property, applicant, branch, ...row } = plain(raw);
        return {
          applicationsId: row.applicationsId,
          applicationNumber: row.applicationNumber,
          status: row.status,
          submittedAt: row.submittedAt,
          decidedAt: row.decidedAt,
          loanAmount: row.loanAmount,
          tenorMonths: row.tenorMonths,
          monthlyInstallment: row.monthlyInstallment,
          applicantName: pii().decrypt(applicant.name ?? null),
          propertyName: property.name,
          propertyArea: property.area ?? null,
          city: property.city,
          branchName: branch?.name ?? null,
          hasRequestedDocs: toBoolean(row.hasRequestedDocs),
          // Tenggat perbaikan dokumen (YYYY-MM-DD); null di luar DOCUMENT_REVISION.
          revisionDueDate: toDateOnly(row.revisionDueDate),
          akadScheduledAt: row.akadScheduledAt ?? null,
          ...(filter.officerView
            ? {
                riskTier: row.riskTier ?? null,
                approverRevisionCount: Number(row.approverRevisionCount ?? 0),
                submittedForApprovalAt: row.submittedForApprovalAt ?? null,
                // Hanya bila sudah diputus. STAFF pada pengajuan disetujui = alur lama.
                decidedByRole: row.decidedAt ? row.decidedByRole ?? null : null,
                propertyUnavailable: toBoolean(row.propertyUnavailable) ?? false,
              }
            : {}),
        };
      }),
      total,
    };
  }

  /** Pengajuan nasabah yang masih berjalan (selain COMPLETED dan REJECTED), atau null. */
  async findActiveByUser(appUsersId, tx) {
    const row = await this.#db.run(() =>
      ApplicationRow.findOne({
        attributes: ATTRIBUTES,
        where: { appUsersId, status: { [Op.in]: ACTIVE_STATUSES } },
        order: [['submittedAt', 'DESC']],
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    return row ? toApplication(row) : null;
  }

  /**
   * Nomor berikutnya: {prefix}-{tahun}-{urut 4 digit}, mis. KPR-2026-0016.
   *
   * Urutan per tahun di gry_application_counters. increment (UPDATE ...
   * SET last_value = last_value + 1) mengunci baris tahunnya sampai transaksi
   * I1 selesai, jadi dua pengajuan bersamaan tidak pernah mendapat nomor yang
   * sama; nilai barunya dibaca di transaksi yang sama.
   */
  async nextApplicationNumber(tx) {
    const year = currentYearWib();
    const options = BaseRepository.options(tx);

    const value = await this.#db.run(async () => {
      const exists = await ApplicationCounter.count({ where: { year }, ...options });
      if (!exists) {
        try {
          await ApplicationCounter.create({ year, lastValue: 0 }, options);
        } catch (error) {
          // Pengajuan lain baru saja membuat baris tahun ini: pakai yang itu.
          if (error?.name !== 'SequelizeUniqueConstraintError') throw error;
        }
      }
      await ApplicationCounter.increment('lastValue', { by: 1, where: { year }, ...options });
      const counter = await ApplicationCounter.findByPk(year, { attributes: ['lastValue'], raw: true, ...options });
      return Number(counter.lastValue);
    });

    return `${this.#numberPrefix}-${year}-${String(value).padStart(4, '0')}`;
  }

  /**
   * Id pemohon yang namanya mengandung q, tanpa peduli huruf besar-kecil.
   * Nama di gry_app_users terenkripsi (IV acak), jadi pencarian di SQL tidak
   * bisa dipakai: nama didekripsi dan dicocokkan di sini.
   */
  async #userIdsByName(q) {
    const needle = String(q).trim().toUpperCase();
    if (!needle) return [];
    const users = await this.#db.run(() =>
      AppUser.findAll({ attributes: ['appUsersId', 'name'], where: { role: 'NASABAH' }, raw: true })
    );
    return users
      .filter((user) => String(pii().decrypt(user.name) ?? '').toUpperCase().includes(needle))
      .map((user) => user.appUsersId);
  }

  async create(data, tx) {
    const created = await this.#db.run(() =>
      ApplicationRow.create(
        {
          applicationNumber: data.applicationNumber,
          appUsersId: data.appUsersId,
          propertiesId: data.propertiesId,
          ratesId: data.ratesId,
          branchesId: data.branchesId ?? null,
          loanAmount: data.loanAmount,
          tenorMonths: data.tenorMonths,
          dpPercentage: data.dpPercentage,
          dpSource: data.dpSource ?? null,
          propertyPriceSnapshot: data.propertyPriceSnapshot,
          interestRateSnapshot: data.interestRateSnapshot,
          monthlyInstallment: data.monthlyInstallment,
          // Data pemohon yang rahasia: disimpan terenkripsi (FieldCipher).
          monthlyIncome: pii().encrypt(data.monthlyIncome),
          existingInstallment: pii().encrypt(data.existingInstallment ?? 0),
          birthDate: pii().encrypt(data.birthDate),
          maritalStatus: pii().encrypt(data.maritalStatus ?? null),
          address: pii().encrypt(data.address ?? null),
          employmentStatus: data.employmentStatus,
          companyName: pii().encrypt(data.companyName ?? null),
          position: pii().encrypt(data.position ?? null),
          employmentDurationMonths: data.employmentDurationMonths,
          statementsAccepted: data.statementsAccepted ? 1 : 0,
          previousApplicationsId: data.previousApplicationsId ?? null,
          status: data.status,
        },
        BaseRepository.options(tx)
      )
    );

    // Dibaca ulang supaya nilai DEFAULT dari database -- submitted_at -- ikut.
    return this.findById(created.applicationsId, tx);
  }

  /**
   * UPDATE bersyarat. Mengembalikan jumlah baris terpengaruh.
   *
   * Syarat `status = expectedFrom` mencegah keputusan ganda: dua staf yang
   * menekan tombol pada saat bersamaan, hanya satu yang barisnya berubah.
   * Pemanggil WAJIB memeriksa hasilnya -- nol berarti ada yang mendahului.
   *
   * @param {boolean|'set'|'keep'|'clear'} decidedAt true/'set' = jam database,
   *   'keep' = tidak diubah (R1/R2: waktu keputusan pemutus dipertahankan),
   *   false/'clear' = NULL. Lihat statusMachine.decidedAtChange.
   * @param {{revisionDueDate?: string|null, incrementApproverRevision?: boolean}} [options]
   *   revisionDueDate: tenggat perbaikan (YYYY-MM-DD); dikosongkan saat keluar
   *   dari DOCUMENT_REVISION. incrementApproverRevision: L3 REQUEST_REVISION.
   */
  async transitionStatus(id, expectedFrom, to, decidedAt, tx, { revisionDueDate = null, incrementApproverRevision = false } = {}) {
    const values = {
      status: to,
      revisionDueDate: toDate(revisionDueDate),
      updatedAt: now(),
    };
    // Jam database, bukan jam server aplikasi, supaya lama proses tidak
    // melenceng karena selisih jam dua mesin.
    if (decidedAt === true || decidedAt === 'set') values.decidedAt = now();
    else if (decidedAt !== 'keep') values.decidedAt = null;
    if (incrementApproverRevision) values.approverRevisionCount = literal('APPROVER_REVISION_COUNT + 1');

    const [affected] = await this.#db.run(() =>
      ApplicationRow.update(
        values,
        { where: { applicationsId: id, status: expectedFrom }, ...BaseRepository.options(tx) }
      )
    );
    return affected;
  }
}

export { currentYearWib };
export default ApplicationRepository;
