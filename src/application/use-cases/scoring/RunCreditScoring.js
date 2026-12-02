'use strict';

const {
  NotFoundError,
  DocumentsIncompleteError,
  InvalidStateTransitionError,
} = require('../../../domain/errors');
const { APPLICATION_STATUS, DOKUMEN_WAJIB } = require('../../../domain/constants');
const { recordCreditScore } = require('../../shared/recordCreditScore');

const SCORABLE_STATUSES = Object.freeze([
  APPLICATION_STATUS.CREDIT_SCORING,
  APPLICATION_STATUS.UNDER_REVIEW,
]);

class RunCreditScoring {
  /**
   * @param {{
   *   applications: import('../../../domain/repositories').ApplicationRepository,
   *   documents: import('../../../domain/repositories').DocumentRepository,
   *   scores: import('../../../domain/repositories').ScoreRepository,
   *   statusHistory: import('../../../domain/repositories').StatusHistoryRepository,
   *   unitOfWork: import('../../ports').UnitOfWork,
   *   dsrLimitPercent: number,
   *   ruleVersion: string
   * }} deps
   */
  constructor({ applications, documents, scores, statusHistory, unitOfWork, dsrLimitPercent, ruleVersion }) {
    this.applications = applications;
    this.documents = documents;
    this.scores = scores;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
    this.dsrLimitPercent = dsrLimitPercent;
    this.ruleVersion = ruleVersion;
  }

  async execute({ actor, applicationsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');

    // Skor adalah dasar keputusan. Menambah skor sesudah keputusan membuat
    // skor "terbaru" berbeda dari yang dilihat pemutus.
    if (application.isFinal()) {
      throw new InvalidStateTransitionError(application.status, APPLICATION_STATUS.UNDER_REVIEW);
    }

    // Tanpa penjagaan ini, skor bisa dihitung atas penghasilan yang belum
    // diverifikasi siapa pun.
    const verified = await this.documents.verifiedTypes(applicationsId);
    const required = DOKUMEN_WAJIB[application.employmentStatus] ?? [];
    const missing = required.filter((type) => !verified.includes(type));
    if (missing.length > 0) {
      throw new DocumentsIncompleteError(missing);
    }

    // UNDER_REVIEW diizinkan untuk hitung ulang sebelum keputusan.
    if (!SCORABLE_STATUSES.includes(application.status)) {
      throw new InvalidStateTransitionError(application.status, APPLICATION_STATUS.UNDER_REVIEW);
    }

    return this.unitOfWork.run((tx) =>
      recordCreditScore({ application, actorId: actor.appUsersId, tx }, this)
    );
  }
}

module.exports = RunCreditScoring;
