'use strict';

const BaseRepository = require('../../database/oracle/BaseRepository');
const {
  toCamel,
  toDateOnly,
  outNumber,
  paginationClause,
  paginationBinds,
} = require('../../database/oracle/mapper');
const Application = require('../../../domain/entities/Application');
const { ApplicationRepository } = require('../../../domain/repositories');

const COLUMNS = `
  applications_id, application_number, app_users_id, properties_id, rates_id,
  loan_amount, tenor_months, dp_percentage, property_price_snapshot,
  interest_rate_snapshot, monthly_installment, monthly_income,
  existing_installment, birth_date, employment_status,
  employment_duration_months, status, submitted_at, decided_at, updated_at`;

function toApplication(row) {
  const r = toCamel(row);
  return new Application({
    ...r,
    // birth_date bertipe DATE, bukan TIMESTAMP. Dikirim sebagai 'YYYY-MM-DD'
    // supaya pergeseran zona waktu tidak menggeser tanggal lahir satu hari.
    birthDate: toDateOnly(r.birthDate),
  });
}

class OracleApplicationRepository extends ApplicationRepository {
  #db = new BaseRepository();
  #numberPrefix;

  /** @param {{numberPrefix: string}} options */
  constructor({ numberPrefix }) {
    super();
    this.#numberPrefix = numberPrefix;
  }

  /**
   * @param {object} [tx] wajib diisi bila dipanggil DI DALAM transaksi: tanpa
   *   itu pembacaan memakai koneksi lain dan tidak melihat perubahan yang
   *   belum di-commit, sehingga status yang kembali adalah status lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_applications WHERE applications_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toApplication);
  }

  /** Pengajuan beserta properti, produk bunga, dan pemohonnya. */
  async findDetailById(id) {
    const result = await this.#db.read(
      `SELECT a.applications_id, a.application_number, a.app_users_id,
              a.properties_id, a.rates_id, a.loan_amount, a.tenor_months,
              a.dp_percentage, a.property_price_snapshot, a.interest_rate_snapshot,
              a.monthly_installment, a.monthly_income, a.existing_installment,
              a.birth_date, a.employment_status, a.employment_duration_months,
              a.status, a.submitted_at, a.decided_at, a.updated_at,
              p.name AS property_name, p.city AS property_city,
              p.province AS property_province, p.price AS property_current_price,
              r.rate_name, r.interest_rate AS rate_current_interest,
              u.name AS applicant_name, u.email AS applicant_email,
              u.phone AS applicant_phone
         FROM gry_applications a
         JOIN gry_properties p ON p.properties_id = a.properties_id
         JOIN gry_rates r      ON r.rates_id = a.rates_id
         JOIN gry_app_users u  ON u.app_users_id = a.app_users_id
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
        province: r.propertyProvince,
        // Harga master saat ini, berbeda dari snapshot kalau harga sudah
        // berubah sejak pengajuan dibuat. Keduanya dikirim supaya staf bisa
        // melihat selisihnya.
        currentPrice: r.propertyCurrentPrice,
      },
      rate: {
        ratesId: r.ratesId,
        rateName: r.rateName,
        currentInterestRate: r.rateCurrentInterest,
      },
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
   */
  async search(filter, page) {
    const where = ['1 = 1'];
    const binds = {};

    if (filter.appUsersId) {
      where.push('a.app_users_id = :appUsersId');
      binds.appUsersId = filter.appUsersId;
    }
    if (filter.status) {
      where.push('a.status = :status');
      binds.status = filter.status;
    }
    if (filter.city) {
      where.push('UPPER(p.city) = :city');
      binds.city = String(filter.city).toUpperCase();
    }
    if (filter.from) {
      where.push('a.submitted_at >= TO_TIMESTAMP(:fromDate, \'YYYY-MM-DD\')');
      binds.fromDate = filter.from;
    }
    if (filter.to) {
      // Eksklusif di ujung atas: rentang tertutup akan melewatkan pengajuan
      // yang dibuat pada hari terakhir setelah pukul 00:00.
      where.push('a.submitted_at < TO_TIMESTAMP(:toDate, \'YYYY-MM-DD\') + INTERVAL \'1\' DAY');
      binds.toDate = filter.to;
    }

    const clause = where.join(' AND ');

    const total = await this.#db.read(
      `SELECT COUNT(*) AS total
         FROM gry_applications a
         JOIN gry_properties p ON p.properties_id = a.properties_id
        WHERE ${clause}`,
      binds
    );

    const rows = await this.#db.read(
      `SELECT a.applications_id, a.application_number, a.app_users_id,
              a.loan_amount, a.tenor_months, a.monthly_installment,
              a.status, a.submitted_at, a.decided_at,
              p.name AS property_name, p.city AS property_city,
              u.name AS applicant_name
         FROM gry_applications a
         JOIN gry_properties p ON p.properties_id = a.properties_id
         JOIN gry_app_users u  ON u.app_users_id = a.app_users_id
        WHERE ${clause}
        ORDER BY a.submitted_at DESC, a.applications_id DESC
        ${paginationClause()}`,
      { ...binds, ...paginationBinds(page) }
    );

    return {
      items: BaseRepository.all(rows, toCamel),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  /**
   * Nomor pengajuan berikutnya dari gry_seq_app_number.
   *
   * Awalan dibaca dari konfigurasi, bukan ditulis tetap. Sequence dimulai dari
   * 7 untuk melanjutkan data contoh SIM-KPR-00001..00006, tapi data nyata
   * memakai awalannya sendiri supaya tidak memakai penanda data contoh.
   */
  async nextApplicationNumber(tx) {
    const result = await this.#db.read(
      'SELECT gry_seq_app_number.NEXTVAL AS seq FROM dual',
      {},
      tx
    );
    const seq = Number(toCamel(result.rows[0]).seq);
    return `${this.#numberPrefix}-${String(seq).padStart(5, '0')}`;
  }

  async create(data, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_applications
         (application_number, app_users_id, properties_id, rates_id,
          loan_amount, tenor_months, dp_percentage,
          property_price_snapshot, interest_rate_snapshot, monthly_installment,
          monthly_income, existing_installment, birth_date,
          employment_status, employment_duration_months, status)
       VALUES
         (:applicationNumber, :appUsersId, :propertiesId, :ratesId,
          :loanAmount, :tenorMonths, :dpPercentage,
          :propertyPriceSnapshot, :interestRateSnapshot, :monthlyInstallment,
          :monthlyIncome, :existingInstallment,
          TO_DATE(:birthDate, 'YYYY-MM-DD'),
          :employmentStatus, :employmentDurationMonths, :status)
       RETURNING applications_id INTO :id`,
      {
        applicationNumber: data.applicationNumber,
        appUsersId: data.appUsersId,
        propertiesId: data.propertiesId,
        ratesId: data.ratesId,
        loanAmount: data.loanAmount,
        tenorMonths: data.tenorMonths,
        dpPercentage: data.dpPercentage,
        propertyPriceSnapshot: data.propertyPriceSnapshot,
        interestRateSnapshot: data.interestRateSnapshot,
        monthlyInstallment: data.monthlyInstallment,
        monthlyIncome: data.monthlyIncome,
        existingInstallment: data.existingInstallment ?? 0,
        birthDate: data.birthDate,
        employmentStatus: data.employmentStatus,
        employmentDurationMonths: data.employmentDurationMonths,
        status: data.status,
        id: outNumber(),
      },
      tx
    );

    const applicationsId = result.outBinds.id[0];
    // Dibaca ulang supaya nilai DEFAULT dari database -- submitted_at -- ikut
    // terbawa, bukan ditebak di sisi aplikasi.
    const select = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_applications WHERE applications_id = :id`,
      { id: applicationsId },
      tx
    );
    return BaseRepository.first(select, toApplication);
  }

  /**
   * UPDATE bersyarat. Mengembalikan jumlah baris terpengaruh.
   *
   * Syarat `AND status = :expectedFrom` adalah yang mencegah keputusan ganda:
   * dua staf yang menekan tombol setuju pada saat bersamaan, hanya satu yang
   * barisnya berubah. Pemanggil WAJIB memeriksa hasilnya -- nol berarti ada
   * yang mendahului, dan transaksinya harus dibatalkan, bukan dilanjutkan ke
   * langkah berikutnya. Itu persis bug yang pernah ada di 06-transaksi.sql.
   */
  async transitionStatus(id, expectedFrom, to, setDecidedAt, tx) {
    const result = await this.#db.write(
      `UPDATE gry_applications
          SET status = :toStatus,
              decided_at = CASE WHEN :setDecided = 1 THEN SYSTIMESTAMP ELSE NULL END,
              updated_at = SYSTIMESTAMP
        WHERE applications_id = :id
          AND status = :expectedFrom`,
      {
        id,
        toStatus: to,
        expectedFrom,
        // Jam database, bukan jam server aplikasi: submitted_at juga diisi
        // SYSTIMESTAMP, dan selisih jam antara dua mesin akan membuat lama
        // proses di gry_lap_ringkasan ikut melenceng.
        //
        // NULL di luar APPROVED dan REJECTED. ck_gry_applications_decided
        // mewajibkannya kosong untuk status lain, termasuk saat
        // REQUEST_REVISION mengembalikan status ke DOCUMENT_VERIFICATION.
        setDecided: setDecidedAt ? 1 : 0,
      },
      tx
    );
    return result.rowsAffected ?? 0;
  }
}

module.exports = OracleApplicationRepository;
