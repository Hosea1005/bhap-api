'use strict';

const { assertTenorRange } = require('./assertTenorRange');

class CreateRate {
  /**
   * @param {{
   *   rates: import('../../../domain/repositories').RateRepository
   * }} deps
   */
  constructor({ rates }) { this.rates = rates; }
  async execute(data) {
    assertTenorRange(data.minTenorMonths, data.maxTenorMonths);
    return this.rates.create(data);
  }
}

module.exports = CreateRate;
