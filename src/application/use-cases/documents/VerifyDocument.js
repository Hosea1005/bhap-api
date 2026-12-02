'use strict';

const {
  NotFoundError,
  BusinessRuleError,
  ValidationError,
} = require('../../../domain/errors');
const {
  APPLICATION_STATUS,
  DOCUMENT_STATUS,
  DOKUMEN_WAJIB,
} = require('../../../domain/constants');
const { recordCreditScore } = require('../../shared/recordCreditScore');

class VerifyDocument {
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
    this.dsrLimitPercent = dsrLimitPercent;
    this.ruleVersion = ruleVersion;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
  }

  async execute({ actor, applicationsId, documentsId, verificationStatus, rejectionReason }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');

    // Di luar tahap ini, mengubah verifikasi akan menggugurkan dasar skor atau
    // keputusan. Perbaikan sesudah scoring lewat aksi REQUEST_REVISION.
    if (application.status !== APPLICATION_STATUS.DOCUMENT_VERIFICATION) {
      throw new BusinessRuleError(
        'Dokumen hanya bisa diverifikasi saat pengajuan berstatus DOCUMENT_VERIFICATION.',
        { status: application.status }
      );
    }

    const document = await this.documents.findById(documentsId);
    if (!document || Number(document.applicationsId) !== Number(applicationsId)) {
      throw new NotFoundError('Dokumen tidak ditemukan.');
    }

    if (verificationStatus === DOCUMENT_STATUS.REJECTED && !rejectionReason) {
      // Diperiksa di sini supaya pesannya menempel pada field yang benar.
      // ck_gry_documents_reason tetap menjadi penjaga terakhir.
      throw new ValidationError('Dokumen yang ditolak wajib disertai alasan.', [
        { field: 'rejectionReason', issue: 'required' },
      ]);
    }

    return this.unitOfWork.run(async (tx) => {
      const updated = await this.documents.verify(
        documentsId,
        { verificationStatus, verifiedBy: actor.appUsersId, rejectionReason },
        tx
      );

      // Begitu seluruh dokumen wajib terverifikasi, pengajuan maju ke
      // CREDIT_SCORING, langsung diskor, lalu masuk UNDER_REVIEW. Semuanya satu
      // transaksi, sehingga staf selalu melihat skor sebelum memutus.
      if (verificationStatus === DOCUMENT_STATUS.VERIFIED) {
        // tx diteruskan: dokumen yang baru saja diverifikasi di transaksi
        // ini belum terlihat dari koneksi lain, sehingga tanpa tx pengajuan
        // tidak akan pernah maju pada dokumen terakhir.
        const verified = await this.documents.verifiedTypes(applicationsId, tx);
        const required = DOKUMEN_WAJIB[application.employmentStatus] ?? [];
        const complete = required.every((type) => verified.includes(type));

        if (complete) {
          const to = APPLICATION_STATUS.CREDIT_SCORING;
          const moved = await this.applications.transitionStatus(
            applicationsId,
            application.status,
            to,
            false,
            tx
          );
          if (moved > 0) {
            await this.statusHistory.create(
              {
                applicationsId,
                fromStatus: application.status,
                toStatus: to,
                changedBy: actor.appUsersId,
                notes: 'Seluruh dokumen wajib terverifikasi',
              },
              tx
            );
            await recordCreditScore(
              { application: { ...application, status: to }, actorId: actor.appUsersId, tx },
              this
            );
          }
        }
      }

      return updated;
    });
  }
}

module.exports = VerifyDocument;
