'use strict';

const annuity = require('../../../domain/services/annuity');
const { loadActiveRate } = require('../../shared/loadActiveRate');

class CalculateInstallment {
  /**
   * @param {{
   *   rates: import('../../../domain/repositories').RateRepository
   * }} deps
   */
  constructor({ rates }) {
    this.rates = rates;
  }

  async execute({ propertyPrice, dpPercentage, tenorMonths, ratesId }) {
    const rate = await loadActiveRate(this.rates, ratesId, tenorMonths);

    const loanAmount = annuity.loanAmountFromPrice({ propertyPrice, dpPercentage });
    const monthlyInstallment = annuity.monthlyInstallment({
      principal: loanAmount,
      annualRatePercent: rate.interestRate,
      tenorMonths,
    });

    // Total dihitung di server meski klien bisa menghitungnya sendiri, supaya
    // angka yang ditampilkan web dan mobile tidak pernah berbeda karena
    // perbedaan pembulatan di dua bahasa.
    const { totalPayment, totalInterest } = annuity.totals({
      monthlyInstallment,
      tenorMonths,
      principal: loanAmount,
    });

    return {
      propertyPrice,
      dpAmount: propertyPrice - loanAmount,
      loanAmount,
      tenorMonths,
      ratesId: rate.ratesId,
      interestRate: rate.interestRate,
      monthlyInstallment,
      totalPayment,
      totalInterest,
    };
  }
}

module.exports = CalculateInstallment;
