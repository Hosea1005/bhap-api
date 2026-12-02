'use strict';

class ListMySimulations {
  /**
   * @param {{
   *   simulations: import('../../../domain/repositories').SimulationRepository
   * }} deps
   */
  constructor({ simulations }) {
    this.simulations = simulations;
  }
  async execute({ appUsersId, simulationType, page }) {
    return this.simulations.listByUser(appUsersId, { simulationType }, page);
  }
}

module.exports = ListMySimulations;
