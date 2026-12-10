import BaseRepository from '../database/BaseRepository.js';
import {
  toCamel,
  toBoolean,
  fromBoolean,
  toDateOnly,
  outNumber,
  inNumber,
} from '../database/mapper.js';

/**
 * gry_rates: rate_name, interest_rate, min/max_tenor_months, is_active,
 * effective_date, created_at + fixed_period_months, updated_at (12-handoff).
 */

const RATE_COLUMNS = `rates_id, rate_name, interest_rate, fixed_period_months, min_tenor_months,
  max_tenor_months, is_active, effective_date, created_at, updated_at`;

function toRate(row) {
  const r = toCamel(row);
  return {
    ratesId: r.ratesId,
    rateName: r.rateName,
    interestRate: r.interestRate,
    fixedPeriodMonths: r.fixedPeriodMonths ?? null,
    minTenorMonths: r.minTenorMonths,
    maxTenorMonths: r.maxTenorMonths,
    isActive: toBoolean(r.isActive),
    // DATE tanpa jam supaya pergeseran zona waktu tidak menggesernya.
    effectiveDate: toDateOnly(r.effectiveDate),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt ?? null,
  };
}

class RateRepository {
  #db = new BaseRepository();

  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${RATE_COLUMNS} FROM gry_rates WHERE rates_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toRate);
  }

  /**
   * Default hanya produk aktif. Produk lama tetap di tabel karena masih
   * direferensikan pengajuan historis, tapi tidak boleh ditawarkan lagi.
   * Daftarnya pendek, jadi tidak dipaginasi (G1).
   */
  async list({ includeInactive = false } = {}) {
    const clause = includeInactive ? '1 = 1' : 'is_active = 1';
    const rows = await this.#db.read(
      `SELECT ${RATE_COLUMNS} FROM gry_rates
        WHERE ${clause}
        ORDER BY interest_rate ASC, rates_id ASC`
    );
    return BaseRepository.all(rows, toRate);
  }

  async countActive() {
    const result = await this.#db.read('SELECT COUNT(*) AS total FROM gry_rates WHERE is_active = 1');
    return Number(toCamel(result.rows[0]).total);
  }

  async create(
    { rateName, interestRate, fixedPeriodMonths, minTenorMonths, maxTenorMonths, isActive, effectiveDate },
    tx
  ) {
    const result = await this.#db.write(
      `INSERT INTO gry_rates
         (rate_name, interest_rate, fixed_period_months, min_tenor_months, max_tenor_months,
          is_active, effective_date)
       VALUES
         (:rateName, :interestRate, :fixedPeriodMonths, :minTenorMonths, :maxTenorMonths,
          COALESCE(:isActive, 1), COALESCE(TO_DATE(:effectiveDate, 'YYYY-MM-DD'), SYSDATE))
       RETURNING rates_id INTO :id`,
      {
        rateName,
        interestRate,
        fixedPeriodMonths: inNumber(fixedPeriodMonths),
        minTenorMonths,
        maxTenorMonths,
        isActive: inNumber(fromBoolean(isActive)),
        effectiveDate: effectiveDate ?? null,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  /** fixedPeriodMonths: undefined = tidak diubah, null = dikosongkan. */
  async update(id, { rateName, interestRate, fixedPeriodMonths, minTenorMonths, maxTenorMonths, isActive }, tx) {
    // Mengubah interest_rate di sini TIDAK mengubah pengajuan yang berjalan:
    // nilainya sudah dibekukan di interest_rate_snapshot saat pengajuan dibuat.
    await this.#db.write(
      `UPDATE gry_rates
          SET rate_name = COALESCE(:rateName, rate_name),
              interest_rate = COALESCE(:interestRate, interest_rate),
              fixed_period_months = CASE WHEN :fixedSet = 1 THEN :fixedPeriodMonths
                                         ELSE fixed_period_months END,
              min_tenor_months = COALESCE(:minTenorMonths, min_tenor_months),
              max_tenor_months = COALESCE(:maxTenorMonths, max_tenor_months),
              is_active = COALESCE(:isActive, is_active),
              updated_at = SYSTIMESTAMP
        WHERE rates_id = :id`,
      {
        id,
        rateName: rateName ?? null,
        interestRate: inNumber(interestRate),
        fixedSet: fixedPeriodMonths === undefined ? 0 : 1,
        fixedPeriodMonths: inNumber(fixedPeriodMonths ?? null),
        minTenorMonths: inNumber(minTenorMonths),
        maxTenorMonths: inNumber(maxTenorMonths),
        isActive: inNumber(fromBoolean(isActive)),
      },
      tx
    );
    return this.findById(id, tx);
  }
}

export default RateRepository;
