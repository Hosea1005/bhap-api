'use strict';

const { NotFoundError } = require('../../../domain/errors');

class GetLatestScore {
  /**
   * @param {{
   *   applications: import('../../../domain/repositories').ApplicationRepository,
   *   scores: import('../../../domain/repositories').ScoreRepository
   * }} deps
   */
  constructor({ applications, scores }) {
    this.applications = applications;
    this.scores = scores;
  }

  async execute({ actor, applicationsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    const score = await this.scores.findLatestByApplication(applicationsId);
    if (!score) throw new NotFoundError('Pengajuan ini belum punya skor.');
    return score;
  }
}

module.exports = GetLatestScore;
