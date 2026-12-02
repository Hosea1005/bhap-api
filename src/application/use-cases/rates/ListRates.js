'use strict';

class ListRates {
  /**
   * @param {{
   *   rates: import('../../../domain/repositories').RateRepository
   * }} deps
   */
  constructor({ rates }) { this.rates = rates; }
  async execute({ includeInactive, page }) {
    return this.rates.list({ includeInactive }, page);
  }
}

module.exports = ListRates;
