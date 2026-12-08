import { toIdentityProfile } from '../rules/identityProfile.js';
import * as statusMachine from '../rules/statusMachine.js';
import {
  NotFoundError,
  BusinessRuleError,
  ValidationError,
  AiUnavailableError,
} from '../errors/index.js';
import { APPLICATION_STATUS, DOCUMENT_STATUS, DOKUMEN_WAJIB } from '../constants.js';
import { recordCreditScore } from './shared/recordCreditScore.js';
import { evaluateExtraction } from '../rules/documentMatch.js';
import { streamToBuffer } from './shared/streamToBuffer.js';
import logger from '../utils/logger.js';

/**
 * Alur peninjauan: unggah dan verifikasi dokumen, credit scoring, keputusan.
 *
 * Ini bagian yang paling berisiko ditulis salah, karena hampir setiap langkah
 * mengubah lebih dari satu tabel. Pola transaksinya mengikuti 06-transaksi.sql
 * Skenario A: UPDATE bersyarat lebih dulu, periksa jumlah baris terpengaruh,
 * baru lanjut ke INSERT -- dan batalkan semuanya kalau syaratnya tidak
 * terpenuhi.
 */

class DocumentService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   documents: import('../repositories/documentRepository.js').default,
   *   statusHistory: import('../repositories/statusHistoryRepository.js').default,
   *   fileStorage: import('../integrations/storage/FileStorage.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default,
   *   scores: import('../repositories/scoreRepository.js').default,
   *   dsrLimitPercent: number,
   *   ruleVersion: string,
   *   users: import('../repositories/userRepository.js').default,
   *   identities: import('../repositories/applicantIdentityRepository.js').default,
   *   documentExtractionService: import('../integrations/ai/DocumentExtractionService.js').default | null
   * }} deps
   */
  constructor({
    applications,
    documents,
    statusHistory,
    fileStorage,
    unitOfWork,
    scores,
    dsrLimitPercent,
    ruleVersion,
    users,
    identities,
    documentExtractionService,
  }) {
    this.applications = applications;
    this.documents = documents;
    this.statusHistory = statusHistory;
    this.fileStorage = fileStorage;
    this.unitOfWork = unitOfWork;
    this.scores = scores;
    this.dsrLimitPercent = dsrLimitPercent;
    this.ruleVersion = ruleVersion;
    this.users = users;
    this.identities = identities;
    this.documentExtractionService = documentExtractionService;
  }

  async uploadDocument({ actor, applicationsId, docType, file }) {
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

  async listDocuments({ actor, applicationsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    return this.documents.listByApplication(applicationsId);
  }

  /**
 * Satu-satunya jalan keluar berkas dokumen.
 *
 * Berkasnya berisi KTP dan slip gaji. Kalau foldernya dipasang dengan
 * express.static, siapa pun yang menebak URL bisa mengunduhnya tanpa login,
 * tanpa pemeriksaan peran, dan tanpa jejak. Di sini token diperiksa, lalu
 * kepemilikan, baru berkasnya dialirkan.
 */
  async downloadDocument({ actor, applicationsId, documentsId }) {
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

  async verifyDocument({ actor, applicationsId, documentsId, verificationStatus, rejectionReason }) {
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

  /**
 * Asisten AI untuk staf sebelum memverifikasi dokumen secara manual.
 *
 * Mengekstrak field dari berkas (NIK/nama/tanggal lahir di KTP, nominal gaji
 * di slip gaji, nomor di NPWP) lalu mencocokkannya dengan data yang sudah
 * diisi nasabah sendiri saat mengajukan. Temuannya adalah SARAN. Satu-satunya
 * yang ditulis ke database adalah data identitas hasil ekstraksi KTP/NPWP
 * ke profil pemohon. PATCH
 * /applications/:id/documents/:docId/verify tetap satu-satunya jalan
 * mengubah verification_status, dan tetap keputusan staf.
 *
 * Tidak dibatasi pada status pengajuan tertentu (beda dari VerifyDocument):
 * staf boleh meninjau ulang kapan saja, termasuk pada pengajuan yang sudah
 * diputuskan.
 */
  async assistDocumentVerification({ applicationsId, documentsId }) {
    // Diperiksa sebelum query apa pun: tidak ada gunanya membaca dokumen dari
    // disk hanya untuk gagal di langkah terakhir karena API key belum diisi.
    if (!this.documentExtractionService) {
      throw new AiUnavailableError();
    }

    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');

    const document = await this.documents.findById(documentsId);
    if (!document || Number(document.applicationsId) !== Number(applicationsId)) {
      throw new NotFoundError('Dokumen tidak ditemukan.');
    }

    const applicant = await this.users.findById(application.appUsersId);

    const stream = await this.fileStorage.readStream(document.fileUrl);
    const buffer = await streamToBuffer(stream);

    const extraction = await this.documentExtractionService.extract({
      buffer,
      mimeType: document.mimeType,
      docType: document.docType,
    });

    const { findings, suggestion } = evaluateExtraction({
      docType: document.docType,
      fields: extraction.fields,
      application,
      applicant,
      confidence: extraction.confidence,
    });

    const savedToProfile = await this.#saveIdentity(
      application.appUsersId,
      document.docType,
      extraction.fields
    );

    return {
      documentsId: document.documentsId,
      docType: document.docType,
      extractedFields: extraction.fields,
      extractionConfidence: extraction.confidence,
      extractionWarnings: extraction.warnings,
      findings,
      suggestion,
      savedToProfile,
    };
  }

  /**
   * Setiap ekstraksi KTP/NPWP disimpan ke profil pemohon, apa pun hasil
   * pencocokannya; ekstraksi terbaru menimpa field yang terbaca.
   *
   * Gagal menyimpan tidak menggagalkan saran untuk staf, tetapi terlihat di
   * log dan di savedToProfile: false.
   */
  async #saveIdentity(appUsersId, docType, fields) {
    const profile = toIdentityProfile(docType, fields);
    if (!profile) return false;

    try {
      await this.identities.save(appUsersId, docType, profile);
      return true;
    } catch (error) {
      logger.error(
        { err: error },
        'gagal menyimpan hasil ekstraksi (sql/09-identitas-pemohon.sql sudah dijalankan?)'
      );
      return false;
    }
  }
}

export default DocumentService;
