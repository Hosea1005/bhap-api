import BaseRepository from '../database/BaseRepository.js';
import {
  toCamel,
  toBoolean,
  toDateOnly,
  outNumber,
  paginationClause,
  paginationBinds,
} from '../database/mapper.js';
import Application from '../models/Application.js';

const COLUMNS = `
  a.applications_id, a.application_number, a.app_users_id, a.properties_id, a.rates_id,
  a.branches_id, a.loan_amount, a.tenor_months, a.dp_percentage, a.dp_source,
  a.property_price_snapshot, a.interest_rate_snapshot, a.monthly_installment,
  a.monthly_income, a.existing_installment, a.birth_date, a.marital_status, a.address,
  a.employment_status, a.company_name, a.position, a.employment_duration_months,
  a.statements_accepted, a.previous_applications_id, a.revision_due_date,
  a.status, a.submitted_at, a.decided_at, a.updated_at`;

const ACTIVE_STATUSES = `('SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'CREDIT_SCORING', 'UNDER_REVIEW')`;

// Urutan yang diizinkan (I2 sort). Kunci dari query string, nilai potongan SQL:
// nilai query tidak pernah masuk ke SQL secara langsung.
const SORTS = Object.freeze({
  submittedAt: 'a.submitted_at ASC, a.applications_id ASC',
  '-submittedAt': 'a.submitted_at DESC, a.applications_id DESC',
  decidedAt: 'a.decided_at ASC NULLS LAST, a.applications_id ASC',
  '-decidedAt': 'a.decided_at DESC NULLS LAST, a.applications_id DESC',
});

function toApplication(row) {
  const r = toCamel(row);
  return new Application({
    ...r,
    // Kolom DATE dikirim sebagai 'YYYY-MM-DD' supaya pergeseran zona waktu
    // tidak menggesernya satu hari.
    birthDate: toDateOnly(r.birthDate),
    revisionDueDate: toDateOnly(r.revisionDueDate),
    statementsAccepted: toBoolean(r.statementsAccepted) ?? false,
  });
}

/** Tahun berjalan di WIB: pengajuan 31 Des pukul 23.30 WIB tetap tahun itu. */
function currentYearWib(now = new Date()) {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).getUTCFullYear();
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
    const result = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_applications a WHERE a.applications_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toApplication);
  }

  /** Pengajuan beserta properti, produk bunga, cabang, dan pemohonnya (I3). */
  async findDetailById(id) {
    const result = await this.#db.read(
      `SELECT ${COLUMNS},
              p.name AS property_name, p.city AS property_city, p.area AS property_area,
              p.province AS property_province, p.price AS property_price,
              r.rate_name, r.interest_rate AS rate_interest_rate,
              b.name AS branch_name, b.address AS branch_address, b.city AS branch_city,
              u.name AS applicant_name, u.email AS applicant_email,
              u.phone AS applicant_phone
         FROM gry_applications a
         JOIN gry_properties p ON p.properties_id = a.properties_id
         JOIN gry_rates r      ON r.rates_id = a.rates_id
         JOIN gry_app_users u  ON u.app_users_id = a.app_users_id
         LEFT JOIN gry_branches b ON b.branches_id = a.branches_id
        WHERE a.applications_id = :id`,
      { id }
    );

    const row = result.rows?.[0];
    if (!row) return null;
    const r = toCamel(row);

    return {
      application: toApplication(row),
      property: {
        propertiesId: r.propertiesId,
        name: r.propertyName,
        city: r.propertyCity,
        area: r.propertyArea ?? null,
        province: r.propertyProvince,
        // Harga master saat ini; snapshot ada di application.
        price: r.propertyPrice,
      },
      rate: {
        ratesId: r.ratesId,
        rateName: r.rateName,
        interestRate: r.rateInterestRate,
      },
      branch: r.branchesId
        ? {
            branchesId: r.branchesId,
            name: r.branchName,
            address: r.branchAddress,
            city: r.branchCity,
          }
        : null,
      applicant: {
        appUsersId: r.appUsersId,
        name: r.applicantName,
        email: r.applicantEmail,
        phone: r.applicantPhone,
      },
    };
  }

  /**
   * @param {object} filter
   * @param {number} [filter.appUsersId] dipasang server untuk NASABAH, tidak
   *   pernah diambil dari query string pemanggil berperan NASABAH
   * @param {string[]} [filter.statuses]
   */
  async search(filter, page) {
    const where = ['1 = 1'];
    const binds = {};

    if (filter.appUsersId) {
      where.push('a.app_users_id = :appUsersId');
      binds.appUsersId = filter.appUsersId;
    }
    if (filter.statuses?.length) {
      const names = filter.statuses.map((status, index) => {
        binds[`status${index}`] = status;
        return `:status${index}`;
      });
      where.push(`a.status IN (${names.join(', ')})`);
    }
    if (filter.city) {
      where.push('UPPER(p.city) = :city');
      binds.city = String(filter.city).toUpperCase();
    }
    if (filter.branchesId) {
      where.push('a.branches_id = :branchesId');
      binds.branchesId = filter.branchesId;
    }
    if (filter.from) {
      where.push("a.submitted_at >= TO_TIMESTAMP(:fromDate, 'YYYY-MM-DD')");
      binds.fromDate = filter.from;
    }
    if (filter.to) {
      // Eksklusif di ujung atas supaya hari terakhir ikut penuh.
      where.push("a.submitted_at < TO_TIMESTAMP(:toDate, 'YYYY-MM-DD') + INTERVAL '1' DAY");
      binds.toDate = filter.to;
    }
    if (filter.q) {
      // Nomor pengajuan atau nama pemohon. Karakter wildcard LIKE di-escape
      // supaya "%" dari klien dicari sebagai huruf, bukan pola.
      where.push(
        "(UPPER(a.application_number) LIKE :q ESCAPE '\\' OR UPPER(u.name) LIKE :q ESCAPE '\\')"
      );
      binds.q = `%${String(filter.q).toUpperCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    }

    const clause = where.join(' AND ');
    const from = `
         FROM gry_applications a
         JOIN gry_properties p ON p.properties_id = a.properties_id
         JOIN gry_app_users u  ON u.app_users_id = a.app_users_id
         LEFT JOIN gry_branches b ON b.branches_id = a.branches_id`;

    const total = await this.#db.read(`SELECT COUNT(*) AS total ${from} WHERE ${clause}`, binds);

    const rows = await this.#db.read(
      `SELECT a.applications_id, a.application_number, a.status, a.submitted_at, a.decided_at,
              a.loan_amount, a.tenor_months, a.monthly_installment,
              u.name AS applicant_name, p.name AS property_name, p.area AS property_area,
              p.city, b.name AS branch_name,
              CASE WHEN EXISTS (SELECT 1 FROM gry_revision_requests rr
                                 WHERE rr.applications_id = a.applications_id
                                   AND rr.resolved_at IS NULL)
                   THEN 1 ELSE 0 END AS has_requested_docs
         ${from}
        WHERE ${clause}
        ORDER BY ${SORTS[filter.sort] ?? SORTS['-submittedAt']}
        ${paginationClause()}`,
      { ...binds, ...paginationBinds(page) }
    );

    return {
      items: BaseRepository.all(rows, (raw) => {
        const row = toCamel(raw);
        return { ...row, propertyArea: row.propertyArea ?? null, hasRequestedDocs: toBoolean(row.hasRequestedDocs) };
      }),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  /** Pengajuan nasabah yang masih berjalan (5 status pertama), atau null. */
  async findActiveByUser(appUsersId, tx) {
    const result = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_applications a
        WHERE a.app_users_id = :appUsersId AND a.status IN ${ACTIVE_STATUSES}
        ORDER BY a.submitted_at DESC
        FETCH FIRST 1 ROWS ONLY`,
      { appUsersId },
      tx
    );
    return BaseRepository.first(result, toApplication);
  }

  /**
   * Nomor berikutnya: {prefix}-{tahun}-{urut 4 digit}, mis. KPR-2026-0016.
   *
   * Urutan per tahun di gry_application_counters. UPDATE ... RETURNING
   * mengunci baris tahunnya sampai transaksi I1 selesai, jadi dua pengajuan
   * bersamaan tidak pernah mendapat nomor yang sama.
   */
  async nextApplicationNumber(tx) {
    const year = currentYearWib();
    await this.#db.write(
      `MERGE INTO gry_application_counters c
       USING (SELECT :year AS year FROM dual) s
          ON (c.year = s.year)
        WHEN NOT MATCHED THEN INSERT (year, last_value) VALUES (s.year, 0)`,
      { year },
      tx
    );
    const result = await this.#db.write(
      `UPDATE gry_application_counters
          SET last_value = last_value + 1
        WHERE year = :year
       RETURNING last_value INTO :value`,
      { year, value: outNumber() },
      tx
    );
    const value = Number(result.outBinds.value[0]);
    return `${this.#numberPrefix}-${year}-${String(value).padStart(4, '0')}`;
  }

  async create(data, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_applications
         (application_number, app_users_id, properties_id, rates_id, branches_id,
          loan_amount, tenor_months, dp_percentage, dp_source,
          property_price_snapshot, interest_rate_snapshot, monthly_installment,
          monthly_income, existing_installment, birth_date, marital_status, address,
          employment_status, company_name, position, employment_duration_months,
          statements_accepted, previous_applications_id, status)
       VALUES
         (:applicationNumber, :appUsersId, :propertiesId, :ratesId, :branchesId,
          :loanAmount, :tenorMonths, :dpPercentage, :dpSource,
          :propertyPriceSnapshot, :interestRateSnapshot, :monthlyInstallment,
          :monthlyIncome, :existingInstallment,
          TO_DATE(:birthDate, 'YYYY-MM-DD'), :maritalStatus, :address,
          :employmentStatus, :companyName, :position, :employmentDurationMonths,
          :statementsAccepted, :previousApplicationsId, :status)
       RETURNING applications_id INTO :id`,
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
        monthlyIncome: data.monthlyIncome,
        existingInstallment: data.existingInstallment ?? 0,
        birthDate: data.birthDate,
        maritalStatus: data.maritalStatus ?? null,
        address: data.address ?? null,
        employmentStatus: data.employmentStatus,
        companyName: data.companyName ?? null,
        position: data.position ?? null,
        employmentDurationMonths: data.employmentDurationMonths,
        statementsAccepted: data.statementsAccepted ? 1 : 0,
        previousApplicationsId: data.previousApplicationsId ?? null,
        status: data.status,
        id: outNumber(),
      },
      tx
    );

    // Dibaca ulang supaya nilai DEFAULT dari database -- submitted_at -- ikut.
    return this.findById(result.outBinds.id[0], tx);
  }

  /**
   * UPDATE bersyarat. Mengembalikan jumlah baris terpengaruh.
   *
   * Syarat `AND status = :expectedFrom` mencegah keputusan ganda: dua staf
   * yang menekan tombol pada saat bersamaan, hanya satu yang barisnya berubah.
   * Pemanggil WAJIB memeriksa hasilnya -- nol berarti ada yang mendahului.
   *
   * @param {{revisionDueDate?: string|null}} [options] tenggat perbaikan
   *   (YYYY-MM-DD); dikosongkan saat keluar dari DOCUMENT_REVISION.
   */
  async transitionStatus(id, expectedFrom, to, setDecidedAt, tx, { revisionDueDate = null } = {}) {
    const result = await this.#db.write(
      `UPDATE gry_applications
          SET status = :toStatus,
              decided_at = CASE WHEN :setDecided = 1 THEN SYSTIMESTAMP ELSE NULL END,
              revision_due_date = TO_DATE(:dueDate, 'YYYY-MM-DD'),
              updated_at = SYSTIMESTAMP
        WHERE applications_id = :id
          AND status = :expectedFrom`,
      {
        id,
        toStatus: to,
        expectedFrom,
        // Jam database, bukan jam server aplikasi, supaya lama proses tidak
        // melenceng karena selisih jam dua mesin.
        setDecided: setDecidedAt ? 1 : 0,
        dueDate: revisionDueDate,
      },
      tx
    );
    return result.rowsAffected ?? 0;
  }
}

export { currentYearWib };
export default ApplicationRepository;
