import * as annuity from '../rules/annuity.js';
import { loadActiveRate } from './shared/loadActiveRate.js';
import { maxInstallmentWithinDsr, debtServiceRatio } from '../rules/creditScoring.js';
import { round2 } from './shared/round2.js';
import { NotFoundError } from '../errors/index.js';
import { SIMULATION_TYPE } from '../constants.js';

/**
 * Dua arah perhitungan dari rumus yang sama.
 *
 * Simulasi cicilan menjawab "rumah seharga ini, cicilannya berapa".
 * Cek kemampuan menjawab "penghasilan saya sebesar ini, saya mampu rumah berapa".
 *
 * Keduanya tidak menyentuh database. Yang menyimpan adalah service terpisah,
 * sehingga kalkulator di halaman depan tidak menulis satu baris pun dari
 * pengunjung anonim.
 */

class SimulationService {
  /**
   * @param {{
   *   rates: import('../repositories/rateRepository.js').default,
   *   dsrLimitPercent: number,
   *   simulations: import('../repositories/simulationRepository.js').default,
   *   properties: import('../repositories/propertyRepository.js').default
   * }} deps
   */
  constructor({ rates, dsrLimitPercent, simulations, properties }) {
    this.rates = rates;
    this.dsrLimitPercent = dsrLimitPercent;
    this.simulations = simulations;
    this.properties = properties;
  }

  async calculateInstallment({ propertyPrice, dpPercentage, tenorMonths, ratesId }) {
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

  async calculateAffordability({ monthlyIncome, existingInstallment = 0, tenorMonths, ratesId, dpPercentage }) {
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

  async saveSimulation({ appUsersId, simulationType, propertiesId, ...input }) {
    if (propertiesId) {
      const property = await this.properties.findById(propertiesId);
      if (!property) throw new NotFoundError('Properti tidak ditemukan.');
    }

    // Dihitung ulang di server. Kalau klien boleh mengirim monthlyInstallment
    // yang sudah jadi, siapa pun bisa menyimpan simulasi dengan cicilan Rp1
    // lalu memakainya sebagai dasar pengajuan.
    const isInstallment = simulationType === SIMULATION_TYPE.INSTALLMENT;
    const computed = isInstallment
      ? await this.calculateInstallment(input)
      : await this.calculateAffordability(input);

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

  async listMySimulations({ appUsersId, simulationType, page }) {
    return this.simulations.listByUser(appUsersId, { simulationType }, page);
  }

  async deleteMySimulation({ appUsersId, id }) {
    const removed = await this.simulations.remove(id, appUsersId);
    if (removed === 0) throw new NotFoundError('Simulasi tidak ditemukan.');
  }
}

export default SimulationService;
