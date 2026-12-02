'use strict';

const { NotFoundError } = require('../../../domain/errors');

const RELATED_SIMULATION_LIMIT = 10;

class GetApplicationDetail {
  /**
   * @param {{
   *   applications: import('../../../domain/repositories').ApplicationRepository,
   *   documents: import('../../../domain/repositories').DocumentRepository,
   *   scores: import('../../../domain/repositories').ScoreRepository,
   *   simulations: import('../../../domain/repositories').SimulationRepository
   * }} deps
   */
  constructor({ applications, documents, scores, simulations }) {
    this.simulations = simulations;
    this.applications = applications;
    this.documents = documents;
    this.scores = scores;
  }

  async execute({ actor, id }) {
    const detail = await this.applications.findDetailById(id);
    if (!detail) throw new NotFoundError('Pengajuan tidak ditemukan.');

    // Melempar NotFoundError untuk milik orang lain, bukan ForbiddenError.
    detail.application.assertVisibleTo(actor);

    const { appUsersId, propertiesId } = detail.application;
    const [documents, score, simulations] = await Promise.all([
      this.documents.listByApplication(id),
      this.scores.findLatestByApplication(id),
      // Simulasi tersimpan milik pemohon: untuk properti ini, ditambah yang
      // tidak mengacu properti mana pun (umumnya cek kemampuan).
      this.simulations.listByUser(
        appUsersId,
        { relatedPropertiesId: propertiesId },
        { page: 1, pageSize: RELATED_SIMULATION_LIMIT }
      ),
    ]);

    return { ...detail, documents, score, simulations: simulations.items };
  }
}

module.exports = GetApplicationDetail;
