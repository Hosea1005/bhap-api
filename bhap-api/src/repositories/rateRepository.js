import BaseRepository from '../database/BaseRepository.js';
import { plain, toBoolean, fromBoolean, toDateOnly } from '../database/mapper.js';
import { Rate } from '../database/models/index.js';
import { Op, now, toDate } from '../database/sql.js';

/**
 * gry_rates: rate_name, interest_rate, min/max_tenor_months, is_active,
 * effective_date, created_at + fixed_period_months, updated_at (12-handoff).
 */

const ATTRIBUTES = [
  'ratesId', 'rateName', 'interestRate', 'fixedPeriodMonths', 'minTenorMonths',
  'maxTenorMonths', 'isActive', 'effectiveDate', 'createdAt', 'updatedAt',
];

function toRate(row) {
  const r = plain(row);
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
    const row = await this.#db.run(() =>
      Rate.findByPk(id, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toRate(row) : null;
  }

  /**
   * Default hanya produk aktif. Produk lama tetap di tabel karena masih
   * direferensikan pengajuan historis, tapi tidak boleh ditawarkan lagi.
   * effectiveOn ('YYYY-MM-DD'): hanya produk yang effective_date-nya sudah
   * lewat atau hari itu. Daftarnya pendek, jadi tidak dipaginasi (G1).
   */
  async list({ includeInactive = false, effectiveOn } = {}) {
    const where = includeInactive ? {} : { isActive: 1 };
    if (effectiveOn) where.effectiveDate = { [Op.lte]: toDate(effectiveOn) };
    const rows = await this.#db.run(() =>
      Rate.findAll({
        attributes: ATTRIBUTES,
        where,
        order: [['interestRate', 'ASC'], ['ratesId', 'ASC']],
        raw: true,
      })
    );
    return rows.map(toRate);
  }

  async countActive() {
    return this.#db.run(() => Rate.count({ where: { isActive: 1 } }));
  }

  /** isActive dan effectiveDate yang tidak dikirim memakai DEFAULT tabel (1, SYSDATE). */
  async create(
    { rateName, interestRate, fixedPeriodMonths, minTenorMonths, maxTenorMonths, isActive, effectiveDate },
    tx
  ) {
    const values = {
      rateName,
      interestRate,
      fixedPeriodMonths: fixedPeriodMonths ?? null,
      minTenorMonths,
      maxTenorMonths,
    };
    if (isActive != null) values.isActive = fromBoolean(isActive);
    if (effectiveDate != null) values.effectiveDate = toDate(effectiveDate);

    const created = await this.#db.run(() => Rate.create(values, BaseRepository.options(tx)));
    return this.findById(created.ratesId, tx);
  }

  /**
   * PATCH: field null/undefined tidak diubah. fixedPeriodMonths: undefined =
   * tidak diubah, null = dikosongkan.
   */
  async update(id, { rateName, interestRate, fixedPeriodMonths, minTenorMonths, maxTenorMonths, isActive }, tx) {
    // Mengubah interest_rate di sini TIDAK mengubah pengajuan yang berjalan:
    // nilainya sudah dibekukan di interest_rate_snapshot saat pengajuan dibuat.
    const values = { updatedAt: now() };
    if (rateName != null) values.rateName = rateName;
    if (interestRate != null) values.interestRate = interestRate;
    if (fixedPeriodMonths !== undefined) values.fixedPeriodMonths = fixedPeriodMonths;
    if (minTenorMonths != null) values.minTenorMonths = minTenorMonths;
    if (maxTenorMonths != null) values.maxTenorMonths = maxTenorMonths;
    if (isActive != null) values.isActive = fromBoolean(isActive);

    await this.#db.run(() => Rate.update(values, { where: { ratesId: id }, ...BaseRepository.options(tx) }));
    return this.findById(id, tx);
  }
}

export default RateRepository;
