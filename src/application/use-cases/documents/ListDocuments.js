'use strict';

const { NotFoundError } = require('../../../domain/errors');

class ListDocuments {
  /**
   * @param {{
   *   applications: import('../../../domain/repositories').ApplicationRepository,
   *   documents: import('../../../domain/repositories').DocumentRepository
   * }} deps
   */
  constructor({ applications, documents }) {
    this.applications = applications;
    this.documents = documents;
  }

  async execute({ actor, applicationsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    return this.documents.listByApplication(applicationsId);
  }
}

module.exports = ListDocuments;
