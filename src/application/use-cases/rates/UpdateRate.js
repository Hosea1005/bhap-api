'use strict';

const { NotFoundError } = require('../../../domain/errors');
const { assertTenorRange } = require('./assertTenorRange');

class UpdateRate {
  /**
   * @param {{
   *   rates: import('../../../domain/repositories').RateRepository
   * }} deps
   */
  constructor({ rates }) { this.rates = rates; }
  async execute({ id, ...patch }) {
    const current = await this.rates.findById(id);
    if (!current) throw new NotFoundError('Produk bunga tidak ditemukan.');

    // Diperiksa terhadap nilai gabungan, bukan hanya yang dikirim: PATCH yang
    // hanya mengubah min_tenor tetap bisa membuatnya melewati max_tenor lama.
    assertTenorRange(
      patch.minTenorMonths ?? current.minTenorMonths,
      patch.maxTenorMonths ?? current.maxTenorMonths
    );

    // Mengubah interestRate di sini tidak menyentuh pengajuan yang berjalan:
    // nilainya sudah dibekukan di interest_rate_snapshot.
    return this.rates.update(id, patch);
  }
}

module.exports = UpdateRate;
