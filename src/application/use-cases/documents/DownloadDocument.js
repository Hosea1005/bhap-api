'use strict';

const { NotFoundError } = require('../../../domain/errors');

/**
 * Satu-satunya jalan keluar berkas dokumen.
 *
 * Berkasnya berisi KTP dan slip gaji. Kalau foldernya dipasang dengan
 * express.static, siapa pun yang menebak URL bisa mengunduhnya tanpa login,
 * tanpa pemeriksaan peran, dan tanpa jejak. Di sini token diperiksa, lalu
 * kepemilikan, baru berkasnya dialirkan.
 */
class DownloadDocument {
  /**
   * @param {{
   *   applications: import('../../../domain/repositories').ApplicationRepository,
   *   documents: import('../../../domain/repositories').DocumentRepository,
   *   fileStorage: import('../../ports').FileStorage
   * }} deps
   */
  constructor({ applications, documents, fileStorage }) {
    this.applications = applications;
    this.documents = documents;
    this.fileStorage = fileStorage;
  }

  async execute({ actor, applicationsId, documentsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    const document = await this.documents.findById(documentsId);
    // Dokumen harus benar-benar milik pengajuan di path. Tanpa pemeriksaan
    // ini, pemilik pengajuan A bisa membaca dokumen pengajuan B hanya dengan
    // menyebut id pengajuannya sendiri di path dan id dokumen orang lain.
    if (!document || Number(document.applicationsId) !== Number(applicationsId)) {
      throw new NotFoundError('Dokumen tidak ditemukan.');
    }

    const stream = await this.fileStorage.readStream(document.fileUrl);
    return {
      stream,
      mimeType: document.mimeType ?? 'application/octet-stream',
      fileName: `${document.docType}-${document.documentsId}`,
    };
  }
}

module.exports = DownloadDocument;
