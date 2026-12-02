'use strict';

const { NotFoundError } = require('../../../domain/errors');

class DeleteMySimulation {
  /**
   * @param {{
   *   simulations: import('../../../domain/repositories').SimulationRepository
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

module.exports = DeleteMySimulation;
