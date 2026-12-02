'use strict';

const { NotFoundError } = require('../../../domain/errors');

class GetApplicationTimeline {
  /**
   * @param {{
   *   applications: import('../../../domain/repositories').ApplicationRepository,
   *   statusHistory: import('../../../domain/repositories').StatusHistoryRepository
   * }} deps
   */
  constructor({ applications, statusHistory }) {
    this.applications = applications;
    this.statusHistory = statusHistory;
  }

  async execute({ actor, id }) {
    const application = await this.applications.findById(id);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    return this.statusHistory.listByApplication(id);
  }
}

module.exports = GetApplicationTimeline;
