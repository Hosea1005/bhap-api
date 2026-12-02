'use strict';

const statusMachine = require('../../../domain/services/statusMachine');
const { NotFoundError, BusinessRuleError } = require('../../../domain/errors');
const { APPLICATION_STATUS } = require('../../../domain/constants');

class UploadDocument {
  /**
   * @param {{
   *   applications: import('../../../domain/repositories').ApplicationRepository,
   *   documents: import('../../../domain/repositories').DocumentRepository,
   *   statusHistory: import('../../../domain/repositories').StatusHistoryRepository,
   *   fileStorage: import('../../ports').FileStorage,
   *   unitOfWork: import('../../ports').UnitOfWork
   * }} deps
   */
  constructor({ applications, documents, statusHistory, fileStorage, unitOfWork }) {
    this.applications = applications;
    this.documents = documents;
    this.statusHistory = statusHistory;
    this.fileStorage = fileStorage;
    this.unitOfWork = unitOfWork;
  }

  async execute({ actor, applicationsId, docType, file }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');

    // Hanya pemilik yang boleh mengunggah, termasuk untuk STAFF: dokumen
    // identitas diunggah nasabah sendiri.
    if (!application.isOwnedBy(actor.appUsersId)) {
      throw new NotFoundError('Pengajuan tidak ditemukan.');
    }

    if (application.isFinal()) {
      throw new BusinessRuleError('Pengajuan ini sudah diputuskan, dokumen tidak bisa diubah.');
    }

    const saved = await this.fileStorage.save(file.buffer, {
      prefix: `app-${applicationsId}-${docType}`,
      extension: file.extension,
    });

    return this.unitOfWork.run(async (tx) => {
      const document = await this.documents.create(
        {
          applicationsId,
          docType,
          // Kunci internal penyimpanan, bukan URL yang bisa dibuka browser.
          fileUrl: saved.storageKey,
          fileSize: saved.size,
          mimeType: file.mimeType,
        },
        tx
      );

      // Unggahan pertama memindahkan status dari SUBMITTED ke
      // DOCUMENT_VERIFICATION. Dijalankan di transaksi yang sama supaya status
      // dan riwayatnya tidak pernah berbeda.
      if (application.status === APPLICATION_STATUS.SUBMITTED) {
        await this.#advanceToVerification(application, actor, tx);
      }

      return document;
    });
  }

  async #advanceToVerification(application, actor, tx) {
    const to = APPLICATION_STATUS.DOCUMENT_VERIFICATION;
    statusMachine.assertTransition(application.status, to);

    const moved = await this.applications.transitionStatus(
      application.applicationsId,
      application.status,
      to,
      false,
      tx
    );

    // Nol berarti status sudah berubah di antara pembacaan dan penulisan --
    // misalnya dua dokumen diunggah hampir bersamaan. Bukan error: dokumen
    // tetap tersimpan, hanya transisinya yang tidak perlu diulang.
    if (moved === 0) return;

    await this.statusHistory.create(
      {
        applicationsId: application.applicationsId,
        fromStatus: application.status,
        toStatus: to,
        changedBy: actor.appUsersId,
        notes: 'Dokumen pertama diunggah',
      },
      tx
    );
  }
}

module.exports = UploadDocument;
