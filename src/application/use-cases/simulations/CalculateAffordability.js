'use strict';

const annuity = require('../../../domain/services/annuity');
const {
  maxInstallmentWithinDsr,
  debtServiceRatio,
} = require('../../../domain/services/creditScoring');
const { loadActiveRate } = require('../../shared/loadActiveRate');
const { round2 } = require('../../shared/round2');

class CalculateAffordability {
  /**
   * @param {{
   *   rates: import('../../../domain/repositories').RateRepository,
   *   dsrLimitPercent: number
   * }} deps
   */
  constructor({ rates, dsrLimitPercent }) {
    this.rates = rates;
    this.dsrLimitPercent = dsrLimitPercent;
  }

  async execute({ monthlyIncome, existingInstallment = 0, tenorMonths, ratesId, dpPercentage }) {
    const rate = await loadActiveRate(this.rates, ratesId, tenorMonths);

    // Batas DSR yang sama persis dengan yang dipakai credit scoring. Dua angka
    // terpisah berarti nasabah bisa dinyatakan mampu lalu ditolak oleh skor.
    const maxMonthlyInstallment = maxInstallmentWithinDsr({
      monthlyIncome,
      existingInstallment,
      dsrLimitPercent: this.dsrLimitPercent,
    });

    const maxLoanAmount = annuity.principalFromInstallment({
      installment: maxMonthlyInstallment,
      annualRatePercent: rate.interestRate,
      tenorMonths,
    });

    const maxPropertyPrice = annuity.priceFromLoanAmount({
      loanAmount: maxLoanAmount,
      dpPercentage,
    });

    return {
      monthlyIncome,
      existingInstallment,
      dsrLimit: this.dsrLimitPercent,
      currentDsr:
        existingInstallment > 0
          ? round2(debtServiceRatio({ monthlyInstallment: 0, existingInstallment, monthlyIncome }))
          : 0,
      maxMonthlyInstallment,
      maxLoanAmount,
      maxPropertyPrice,
      tenorMonths,
      ratesId: rate.ratesId,
      interestRate: rate.interestRate,
      // Cicilan lain yang sudah melampaui batas menghasilkan nol, bukan angka
      // negatif. Angka negatif akan tampil sebagai harga rumah minus.
      eligible: maxMonthlyInstallment > 0,
    };
  }
}

module.exports = CalculateAffordability;
