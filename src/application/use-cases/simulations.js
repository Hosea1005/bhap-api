'use strict';

const annuity = require('../../domain/services/annuity');
const { maxInstallmentWithinDsr, debtServiceRatio } = require('../../domain/services/creditScoring');
const { NotFoundError, BusinessRuleError } = require('../../domain/errors');
const { SIMULATION_TYPE } = require('../../domain/constants');

/**
 * Dua arah perhitungan dari rumus yang sama.
 *
 * Simulasi cicilan menjawab "rumah seharga ini, cicilannya berapa".
 * Cek kemampuan menjawab "penghasilan saya sebesar ini, saya mampu rumah berapa".
 *
 * Keduanya tidak menyentuh database. Yang menyimpan adalah use case terpisah,
 * sehingga kalkulator di halaman depan tidak menulis satu baris pun dari
 * pengunjung anonim.
 */

class CalculateInstallment {
  /**
   * @param {{
   *   rates: import('../../domain/ports').RateRepository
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

class CalculateAffordability {
  /**
   * @param {{
   *   rates: import('../../domain/ports').RateRepository,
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

class SaveSimulation {
  /**
   * @param {{
   *   simulations: import('../../domain/ports').SimulationRepository,
   *   rates: import('../../domain/ports').RateRepository,
   *   properties: import('../../domain/ports').PropertyRepository,
   *   calculateInstallment: CalculateInstallment,
   *   calculateAffordability: CalculateAffordability
   * }} deps
   */
  constructor({ simulations, rates, properties, calculateInstallment, calculateAffordability }) {
    this.simulations = simulations;
    this.rates = rates;
    this.properties = properties;
    this.calculateInstallment = calculateInstallment;
    this.calculateAffordability = calculateAffordability;
  }

  async execute({ appUsersId, simulationType, propertiesId, ...input }) {
    if (propertiesId) {
      const property = await this.properties.findById(propertiesId);
      if (!property) throw new NotFoundError('Properti tidak ditemukan.');
    }

    // Dihitung ulang di server. Kalau klien boleh mengirim monthlyInstallment
    // yang sudah jadi, siapa pun bisa menyimpan simulasi dengan cicilan Rp1
    // lalu memakainya sebagai dasar pengajuan.
    const isInstallment = simulationType === SIMULATION_TYPE.INSTALLMENT;
    const computed = isInstallment
      ? await this.calculateInstallment.execute(input)
      : await this.calculateAffordability.execute(input);

    return this.simulations.create({
      appUsersId,
      propertiesId,
      ratesId: computed.ratesId,
      simulationType,
      propertyPrice: isInstallment ? computed.propertyPrice : computed.maxPropertyPrice,
      dpPercentage: input.dpPercentage,
      interestRateSnapshot: computed.interestRate,
      tenorMonths: computed.tenorMonths,
      monthlyIncome: isInstallment ? null : computed.monthlyIncome,
      existingInstallment: isInstallment ? null : computed.existingInstallment,
      monthlyInstallment: isInstallment
        ? computed.monthlyInstallment
        : computed.maxMonthlyInstallment,
      maxAffordablePrice: isInstallment ? null : computed.maxPropertyPrice,
    });
  }
}

class ListMySimulations {
  /**
   * @param {{
   *   simulations: import('../../domain/ports').SimulationRepository
   * }} deps
   */
  constructor({ simulations }) {
    this.simulations = simulations;
  }
  async execute({ appUsersId, simulationType, page }) {
    return this.simulations.listByUser(appUsersId, { simulationType }, page);
  }
}

class DeleteMySimulation {
  /**
   * @param {{
   *   simulations: import('../../domain/ports').SimulationRepository
   * }} deps
   */
  constructor({ simulations }) {
    this.simulations = simulations;
  }
  async execute({ appUsersId, id }) {
    const removed = await this.simulations.remove(id, appUsersId);
    if (removed === 0) throw new NotFoundError('Simulasi tidak ditemukan.');
  }
}

/**
 * Produk bunga harus aktif, dan tenornya harus masuk rentang produk itu --
 * bukan sekadar 12 sampai 360. Produk fixed 5 tahun dengan tenor maksimum 240
 * bulan tidak boleh disimulasikan untuk 300 bulan.
 */
async function loadActiveRate(rates, ratesId, tenorMonths) {
  const rate = await rates.findById(ratesId);
  if (!rate) throw new NotFoundError('Produk bunga tidak ditemukan.');

  if (!rate.isActive) {
    throw new BusinessRuleError('Produk bunga tersebut sudah tidak ditawarkan.');
  }

  if (tenorMonths < rate.minTenorMonths || tenorMonths > rate.maxTenorMonths) {
    throw new BusinessRuleError(
      `Tenor untuk produk ${rate.rateName} harus antara ${rate.minTenorMonths} dan ${rate.maxTenorMonths} bulan.`,
      { minTenorMonths: rate.minTenorMonths, maxTenorMonths: rate.maxTenorMonths }
    );
  }

  return rate;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

module.exports = {
  CalculateInstallment,
  CalculateAffordability,
  SaveSimulation,
  ListMySimulations,
  DeleteMySimulation,
  loadActiveRate,
};
