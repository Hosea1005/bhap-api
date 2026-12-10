import * as annuity from '../rules/annuity.js';
import { maxInstallmentWithinDsr, debtServiceRatio, round1 } from '../rules/creditScoring.js';
import { loadActiveRate } from './shared/loadActiveRate.js';
import { staticParameters } from './simulationParameterService.js';
import { NotFoundError, ValidationError, BusinessRuleError } from '../errors/index.js';
import { SIMULATION_TYPE } from '../constants.js';

/**
 * Dua arah perhitungan dari rumus yang sama (handoff §7.1-§7.3).
 *
 * Simulasi cicilan (H1) menjawab "rumah seharga ini, cicilannya berapa".
 * Cek kemampuan (H2) menjawab "penghasilan saya segini, mampu rumah berapa".
 *
 * Keduanya tidak menyentuh database selain membaca master. Yang menyimpan
 * adalah H3, sehingga kalkulator di halaman depan tidak menulis satu baris pun
 * dari pengunjung anonim.
 */
class SimulationService {
  /**
   * @param {{
   *   rates: import('../repositories/rateRepository.js').default,
   *   simulations: import('../repositories/simulationRepository.js').default,
   *   properties: import('../repositories/propertyRepository.js').default,
   *   parameters?: {get: () => Promise<object>},
   *   dsrLimitPercent?: number
   * }} deps
   */
  constructor({ rates, simulations, properties, parameters, dsrLimitPercent }) {
    this.rates = rates;
    this.simulations = simulations;
    this.properties = properties;
    this.parameters =
      parameters ?? staticParameters(dsrLimitPercent ? { dsrLimitPercent } : {});
  }

  /** H1. propertiesId atau propertyPrice; DSR ikut bila monthlyIncome dikirim. */
  async calculateInstallment({
    propertiesId,
    propertyPrice,
    dpPercentage,
    tenorMonths,
    ratesId,
    monthlyIncome,
    existingInstallment = 0,
  }) {
    const params = await this.parameters.get();
    assertDpWithin(params, dpPercentage);
    const price = await this.#resolvePrice(propertiesId, propertyPrice);
    const rate = await loadRateForSimulation(this.rates, ratesId, tenorMonths);

    // Total dihitung di server supaya web dan mobile tidak pernah berbeda
    // karena pembulatan di dua bahasa.
    const sim = annuity.simulate({
      propertyPrice: price,
      dpPercentage,
      tenorMonths,
      annualRatePercent: rate.interestRate,
    });

    const result = {
      propertyPrice: price,
      tenorMonths,
      interestRate: rate.interestRate,
      ...sim,
    };

    if (monthlyIncome) {
      const dsrPercent = debtServiceRatio({
        monthlyInstallment: sim.monthlyInstallment,
        existingInstallment,
        monthlyIncome,
      });
      Object.assign(result, {
        dsrPercent,
        dsrLimitPercent: params.dsrLimitPercent,
        withinLimit: dsrPercent <= params.dsrLimitPercent,
      });
    }
    return result;
  }

  /** H2. Batas aman: cicilan, pinjaman, dan harga rumah maksimum. */
  async calculateAffordability({ monthlyIncome, existingInstallment = 0, tenorMonths, ratesId, dpPercentage }) {
    const params = await this.parameters.get();
    assertDpWithin(params, dpPercentage);
    const rate = await loadRateForSimulation(this.rates, ratesId, tenorMonths);

    // Batas DSR yang sama persis dengan yang dipakai credit scoring.
    const maxMonthlyInstallment = maxInstallmentWithinDsr({
      monthlyIncome,
      existingInstallment,
      dsrLimitPercent: params.dsrLimitPercent,
    });
    const maxLoanAmount = annuity.principalFromInstallment({
      installment: maxMonthlyInstallment,
      annualRatePercent: rate.interestRate,
      tenorMonths,
    });
    const maxPropertyPrice = annuity.priceFromLoanAmount({ loanAmount: maxLoanAmount, dpPercentage });

    return {
      maxMonthlyInstallment,
      maxLoanAmount,
      maxPropertyPrice,
      currentDsr: round1((existingInstallment / monthlyIncome) * 100),
      dsrLimit: params.dsrLimitPercent,
      // Cicilan lain yang sudah melampaui batas menghasilkan nol, bukan
      // angka negatif yang akan tampil sebagai harga rumah minus.
      eligible: maxMonthlyInstallment > 0,
      tenorMonths,
      interestRate: rate.interestRate,
    };
  }

  /** H3. Dihitung ulang di server; klien tidak bisa mengirim hasil jadi. */
  async saveSimulation({ appUsersId, simulationType, propertiesId, ...input }) {
    const isInstallment = simulationType === SIMULATION_TYPE.INSTALLMENT;
    const result = isInstallment
      ? await this.calculateInstallment({ propertiesId, ...input })
      : await this.calculateAffordability(input);
    if (!isInstallment && propertiesId) await this.#resolvePrice(propertiesId);

    const saved = await this.simulations.create({
      appUsersId,
      propertiesId: propertiesId ?? null,
      ratesId: input.ratesId,
      simulationType,
      propertyPrice: isInstallment ? result.propertyPrice : result.maxPropertyPrice,
      dpPercentage: input.dpPercentage,
      interestRateSnapshot: result.interestRate,
      tenorMonths: result.tenorMonths,
      monthlyIncome: input.monthlyIncome ?? null,
      existingInstallment: input.existingInstallment ?? null,
      monthlyInstallment: isInstallment ? result.monthlyInstallment : result.maxMonthlyInstallment,
      maxAffordablePrice: isInstallment ? null : result.maxPropertyPrice,
    });

    return {
      simulationsId: saved.simulationsId,
      appUsersId: saved.appUsersId ?? appUsersId,
      simulationType,
      createdAt: saved.createdAt,
      result,
    };
  }

  async listMySimulations({ appUsersId, simulationType, page }) {
    return this.simulations.listByUser(appUsersId, { simulationType }, page);
  }

  async deleteMySimulation({ appUsersId, id }) {
    const removed = await this.simulations.remove(id, appUsersId);
    if (removed === 0) throw new NotFoundError('Simulasi tidak ditemukan.');
  }

  async #resolvePrice(propertiesId, propertyPrice) {
    if (!propertiesId) return propertyPrice;
    const property = await this.properties.findById(propertiesId);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');
    return Number(property.price);
  }
}

function assertDpWithin(params, dpPercentage) {
  if (dpPercentage < params.dpMinPercent || dpPercentage > params.dpMaxPercent) {
    const message = `DP harus ${params.dpMinPercent}–${params.dpMaxPercent}%.`;
    throw new ValidationError(message, [{ field: 'dpPercentage', issue: 'out_of_range', message }]);
  }
}

/**
 * Untuk kalkulator, tenor di luar rentang produk bunga adalah kesalahan isian
 * (400 dengan field), bukan pelanggaran aturan pengajuan (422).
 */
async function loadRateForSimulation(rates, ratesId, tenorMonths) {
  try {
    return await loadActiveRate(rates, ratesId, tenorMonths);
  } catch (error) {
    if (error instanceof BusinessRuleError) {
      const field = error.details?.minTenorMonths !== undefined ? 'tenorMonths' : 'ratesId';
      throw new ValidationError(error.message, [{ field, issue: 'out_of_range', message: error.message }]);
    }
    throw error;
  }
}

export default SimulationService;
