'use strict';

const { NotFoundError } = require('../../../domain/errors');

class GetRate {
  /**
   * @param {{
   *   rates: import('../../../domain/repositories').RateRepository
   * }} deps
   */
  constructor({ rates }) { this.rates = rates; }
  async execute({ id }) {
    const found = await this.rates.findById(id);
    if (!found) throw new NotFoundError('Produk bunga tidak ditemukan.');
    return found;
  }
}

module.exports = GetRate;
