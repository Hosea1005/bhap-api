'use strict';

const BaseRepository = require('../database/BaseRepository');
const {
  toCamel, toBoolean, fromBoolean, toDateOnly, outNumber,
  paginationClause, paginationBinds,
} = require('../database/mapper');
const { DeveloperRepository, RateRepository } = require('../../domain/ports');

/**
 * Dua tabel master yang kecil dan tidak punya logika sendiri: developer dan
 * produk bunga. Keduanya disatukan dalam satu berkas karena memecahnya hanya
 * akan menghasilkan dua berkas berisi CRUD yang nyaris identik.
 *
 * Catat kolom yang BENAR-BENAR ada di 01-ddl.sql:
 *   gry_developers : name, contact_person, phone, is_active, created_at
 *   gry_rates      : rate_name, interest_rate, min/max_tenor_months,
 *                    is_active, effective_date, created_at
 * Tidak ada email maupun address pada developer.
 */

const DEV_COLUMNS = 'developers_id, name, contact_person, phone, is_active, created_at';
const RATE_COLUMNS =
  'rates_id, rate_name, interest_rate, min_tenor_months, max_tenor_months, is_active, effective_date, created_at';

function toDeveloper(row) {
  const r = toCamel(row);
  return { ...r, isActive: toBoolean(r.isActive) };
}

function toRate(row) {
  const r = toCamel(row);
  return {
    ...r,
    isActive: toBoolean(r.isActive),
    // effective_date bertipe DATE, bukan TIMESTAMP: dikirim tanpa jam supaya
    // pergeseran zona waktu tidak menggesernya satu hari.
    effectiveDate: toDateOnly(r.effectiveDate),
  };
}

class OracleDeveloperRepository extends DeveloperRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${DEV_COLUMNS} FROM gry_developers WHERE developers_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toDeveloper);
  }

  async list(page) {
    const total = await this.#db.read('SELECT COUNT(*) AS total FROM gry_developers');
    const rows = await this.#db.read(
      `SELECT ${DEV_COLUMNS} FROM gry_developers
        ORDER BY name ASC, developers_id ASC
        ${paginationClause()}`,
      paginationBinds(page)
    );
    return {
      items: BaseRepository.all(rows, toDeveloper),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  async create({ name, contactPerson, phone }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_developers (name, contact_person, phone)
       VALUES (:name, :contactPerson, :phone)
       RETURNING developers_id INTO :id`,
      { name, contactPerson: contactPerson ?? null, phone: phone ?? null, id: outNumber() },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async update(id, { name, contactPerson, phone, isActive }, tx) {
    await this.#db.write(
      `UPDATE gry_developers
          SET name = COALESCE(:name, name),
              contact_person = COALESCE(:contactPerson, contact_person),
              phone = COALESCE(:phone, phone),
              is_active = COALESCE(:isActive, is_active)
        WHERE developers_id = :id`,
      {
        id,
        name: name ?? null,
        contactPerson: contactPerson ?? null,
        phone: phone ?? null,
        isActive: isActive === undefined ? null : fromBoolean(isActive),
      },
      tx
    );
    return this.findById(id, tx);
  }
}

class OracleRateRepository extends RateRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${RATE_COLUMNS} FROM gry_rates WHERE rates_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toRate);
  }

  /**
   * Default hanya mengembalikan produk yang aktif.
   *
   * Produk bunga lama harus tetap ada di tabel karena masih direferensikan
   * pengajuan historis lewat rates_id, tapi tidak boleh ditawarkan lagi. Kalau
   * default-nya mengembalikan semua, nasabah bisa memilih produk yang sudah
   * dicabut.
   */
  async list({ includeInactive = false } = {}, page) {
    const clause = includeInactive ? '1 = 1' : 'is_active = 1';

    const total = await this.#db.read(`SELECT COUNT(*) AS total FROM gry_rates WHERE ${clause}`);
    const rows = await this.#db.read(
      `SELECT ${RATE_COLUMNS} FROM gry_rates
        WHERE ${clause}
        ORDER BY interest_rate ASC, rates_id ASC
        ${paginationClause()}`,
      paginationBinds(page)
    );

    return {
      items: BaseRepository.all(rows, toRate),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  async create({ rateName, interestRate, minTenorMonths, maxTenorMonths, effectiveDate }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_rates
         (rate_name, interest_rate, min_tenor_months, max_tenor_months, effective_date)
       VALUES
         (:rateName, :interestRate, :minTenorMonths, :maxTenorMonths,
          COALESCE(TO_DATE(:effectiveDate, 'YYYY-MM-DD'), SYSDATE))
       RETURNING rates_id INTO :id`,
      {
        rateName,
        interestRate,
        minTenorMonths,
        maxTenorMonths,
        effectiveDate: effectiveDate ?? null,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async update(id, { rateName, interestRate, minTenorMonths, maxTenorMonths, isActive }, tx) {
    // Mengubah interest_rate di sini TIDAK mengubah pengajuan yang berjalan:
    // nilainya sudah dibekukan di interest_rate_snapshot saat pengajuan dibuat.
    await this.#db.write(
      `UPDATE gry_rates
          SET rate_name = COALESCE(:rateName, rate_name),
              interest_rate = COALESCE(:interestRate, interest_rate),
              min_tenor_months = COALESCE(:minTenorMonths, min_tenor_months),
              max_tenor_months = COALESCE(:maxTenorMonths, max_tenor_months),
              is_active = COALESCE(:isActive, is_active)
        WHERE rates_id = :id`,
      {
        id,
        rateName: rateName ?? null,
        interestRate: interestRate ?? null,
        minTenorMonths: minTenorMonths ?? null,
        maxTenorMonths: maxTenorMonths ?? null,
        isActive: isActive === undefined ? null : fromBoolean(isActive),
      },
      tx
    );
    return this.findById(id, tx);
  }
}

module.exports = { OracleDeveloperRepository, OracleRateRepository };
