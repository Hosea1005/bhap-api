'use strict';

const { NotFoundError } = require('../../../domain/errors');
const { SIMULATION_TYPE } = require('../../../domain/constants');

class SaveSimulation {
  /**
   * @param {{
   *   simulations: import('../../../domain/repositories').SimulationRepository,
   *   rates: import('../../../domain/repositories').RateRepository,
   *   properties: import('../../../domain/repositories').PropertyRepository,
   *   calculateInstallment: import('./CalculateInstallment'),
   *   calculateAffordability: import('./CalculateAffordability')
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

module.exports = SaveSimulation;
