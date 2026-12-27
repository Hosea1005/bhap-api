import { toIdentityProfile } from '../rules/identityProfile.js';
import * as statusMachine from '../rules/statusMachine.js';
import {
  NotFoundError,
  AiUnavailableError,
  FileContentInvalidError,
  InvalidStateTransitionError,
  DocumentsIncompleteError,
  FileTooLargeError,
  BusinessRuleError,
} from '../errors/index.js';
import {
  APPLICATION_STATUS,
  DOCUMENT_STATUS,
  DOKUMEN_WAJIB,
  UPLOADABLE_STATUSES,
  TIMELINE_EVENT,
  ACTOR_ROLE,
  REVISION_DUE_DAYS,
} from '../constants.js';
import { recordCreditScore } from './shared/recordCreditScore.js';
import { staticParameters } from './simulationParameterService.js';
import { documentView, documentsView, wibDatePlusDays } from './shared/views.js';
import { evaluateExtraction } from '../rules/documentMatch.js';
import { toApplicantDocumentCheck, ASSISTED_DOCUMENT_TYPES } from '../rules/applicantDocumentCheck.js';
import { streamToBuffer } from './shared/streamToBuffer.js';
import { findContentIssue } from '../rules/documentContentCheck.js';
import { toUploadExtraction } from '../rules/uploadExtraction.js';
import logger from '../utils/logger.js';

const S = APPLICATION_STATUS;

/**
 * Dokumen pengajuan: unggah (J1), daftar (J2), unduh (J3), verifikasi (J4),
 * kirim perbaikan (J5), dan asisten AI untuk staf.
 *
 * Hampir setiap langkah mengubah lebih dari satu tabel. Polanya mengikuti
 * 06-transaksi.sql Skenario A: UPDATE bersyarat lebih dulu, periksa jumlah
 * baris terpengaruh, baru lanjut -- dan batalkan semuanya kalau syaratnya
 * tidak terpenuhi.
 */
class DocumentService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   documents: import('../repositories/documentRepository.js').default,
   *   statusHistory: import('../repositories/statusHistoryRepository.js').default,
   *   revisionRequests?: import('../repositories/revisionRequestRepository.js').default,
   *   fileStorage: import('../integrations/storage/FileStorage.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default,
   *   scores: import('../repositories/scoreRepository.js').default,
   *   parameters?: {get: () => Promise<object>},
   *   dsrLimitPercent?: number,
   *   ruleVersion: string,
   *   users: import('../repositories/userRepository.js').default,
   *   identities: import('../repositories/applicantIdentityRepository.js').default,
   *   documentExtractionService: import('../integrations/ai/DocumentExtractionService.js').default | null,
   *   checkUploadContent?: boolean,
   *   now?: () => number
   * }} deps
   */
  constructor({
    applications,
    documents,
    statusHistory,
    revisionRequests,
    fileStorage,
    unitOfWork,
    scores,
    parameters,
    dsrLimitPercent,
    ruleVersion,
    users,
    identities,
    documentExtractionService,
    checkUploadContent = false,
    now = Date.now,
  }) {
    this.applications = applications;
    this.documents = documents;
    this.statusHistory = statusHistory;
    this.revisionRequests = revisionRequests;
    this.fileStorage = fileStorage;
    this.unitOfWork = unitOfWork;
    this.scores = scores;
    this.parameters = parameters ?? staticParameters(dsrLimitPercent ? { dsrLimitPercent } : {});
    this.ruleVersion = ruleVersion;
    this.users = users;
    this.identities = identities;
    this.documentExtractionService = documentExtractionService;
    this.checkUploadContent = checkUploadContent;
    this.now = now;
  }

  /**
   * J1. Hanya pemilik, hanya di SUBMITTED / DOCUMENT_VERIFICATION /
   * DOCUMENT_REVISION. Versi lama jenis yang sama menjadi SUPERSEDED.
   */
  async uploadDocument({ actor, applicationsId, docType, file }) {
    const application = await this.applications.findById(applicationsId);
    if (!application || !application.isOwnedBy(actor.appUsersId)) {
      throw new NotFoundError('Pengajuan tidak ditemukan.');
    }
    if (!UPLOADABLE_STATUSES.includes(application.status)) {
      throw new InvalidStateTransitionError(application.status, application.status);
    }

    const { maxFileSizeBytes } = await this.parameters.get();
    if (file.size > maxFileSizeBytes) throw new FileTooLargeError(maxFileSizeBytes);
    await this.#assertContentMatches({ docType, file });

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
          fileName: file.originalName,
          fileSize: saved.size,
          mimeType: file.mimeType,
        },
        tx
      );

      await this.statusHistory.create(
        {
          applicationsId,
          fromStatus: application.status,
          toStatus: application.status,
          changedBy: actor.appUsersId,
          actorRole: ACTOR_ROLE.NASABAH,
          event: TIMELINE_EVENT.DOCUMENT_UPLOADED,
          docType,
        },
        tx
      );

      // Unggahan pertama: SUBMITTED -> DOCUMENT_VERIFICATION (aktor SYSTEM).
      if (application.status === S.SUBMITTED) {
        await this.#move(application, S.DOCUMENT_VERIFICATION, tx, {
          actorRole: ACTOR_ROLE.SYSTEM,
          notes: 'Dokumen pertama diunggah',
          ignoreRace: true,
        });
      }

      return documentView(document);
    });
  }

  /**
   * Menolak berkas yang isinya jelas bukan docType, sebelum disimpan. AI mati
   * atau gagal tidak menghalangi unggahan: petugas tetap memeriksa di J4.
   */
  async #assertContentMatches({ docType, file }) {
    if (!this.checkUploadContent || !this.documentExtractionService) return;

    let result;
    try {
      result = await this.documentExtractionService.classify({
        buffer: file.buffer,
        mimeType: file.mimeType,
      });
    } catch (error) {
      logger.warn({ err: error, docType }, 'pemeriksaan isi dokumen dilewati: AI gagal');
      return;
    }

    const issue = findContentIssue({ docType, ...result });
    if (issue) {
      throw new FileContentInvalidError(issue.reason, { docType, detectedType: issue.detectedType });
    }
  }

  /** J2. Semua versi; isLatest menandai versi yang berlaku. */
  async listDocuments({ actor, applicationsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);
    const [documents, openRequests] = await Promise.all([
      this.documents.listByApplication(applicationsId),
      this.revisionRequests?.listOpen(applicationsId) ?? [],
    ]);
    return documentsView(documents, openRequests);
  }

  /**
   * J3. Satu-satunya jalan keluar berkas dokumen: token diperiksa, lalu
   * kepemilikan, baru berkasnya dialirkan. Berkasnya berisi KTP dan slip gaji.
   */
  async downloadDocument({ actor, applicationsId, documentsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    const document = await this.documents.findById(documentsId);
    // Dokumen harus milik pengajuan di path, supaya id dokumen orang lain
    // tidak bisa dibaca lewat pengajuan sendiri.
    if (!document || Number(document.applicationsId) !== Number(applicationsId)) {
      throw new NotFoundError('Dokumen tidak ditemukan.');
    }

    const stream = await this.fileStorage.readStream(document.fileUrl);
    return {
      stream,
      mimeType: document.mimeType ?? 'application/octet-stream',
      fileName: document.fileName ?? `${document.docType}-${document.documentsId}`,
    };
  }

  /**
   * J4. Hanya saat DOCUMENT_VERIFICATION dan hanya versi terbaru.
   *   REJECTED -> dokumen masuk requestedDocs, status DOCUMENT_REVISION,
   *               tenggat hari ini (WIB) + 7.
   *   VERIFIED -> bila keempat dokumen wajib versi terbaru VERIFIED, maju ke
   *               CREDIT_SCORING, langsung diskor, lalu UNDER_REVIEW.
   */
  async verifyDocument({ actor, applicationsId, documentsId, verificationStatus, rejectionReason }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    // Pengajuan cabang lain: 404 (35 §6).
    if (actor) application.assertVisibleTo(actor);
    if (application.status !== S.DOCUMENT_VERIFICATION) {
      throw new InvalidStateTransitionError(application.status, application.status);
    }

    const document = await this.documents.findById(documentsId);
    if (!document || Number(document.applicationsId) !== Number(applicationsId)) {
      throw new NotFoundError('Dokumen tidak ditemukan.');
    }
    if (document.isLatest === false) {
      throw new InvalidStateTransitionError(application.status, application.status);
    }

    const rejected = verificationStatus === DOCUMENT_STATUS.REJECTED;
    const params = rejected ? null : await this.parameters.get();

    return this.unitOfWork.run(async (tx) => {
      const updated = await this.documents.verify(
        documentsId,
        { verificationStatus, verifiedBy: actor.appUsersId, rejectionReason },
        tx
      );
      await this.statusHistory.create(
        {
          applicationsId,
          fromStatus: application.status,
          toStatus: application.status,
          changedBy: actor.appUsersId,
          actorRole: ACTOR_ROLE.STAFF,
          event: rejected ? TIMELINE_EVENT.DOCUMENT_REJECTED : TIMELINE_EVENT.DOCUMENT_VERIFIED,
          docType: document.docType,
          notes: rejected ? rejectionReason : null,
        },
        tx
      );

      let applicationStatus = application.status;
      if (rejected) {
        await this.revisionRequests?.createMany(
          applicationsId,
          [{ docType: document.docType, reason: rejectionReason }],
          actor.appUsersId,
          tx
        );
        applicationStatus = await this.#move(application, S.DOCUMENT_REVISION, tx, {
          actorId: actor.appUsersId,
          actorRole: ACTOR_ROLE.STAFF,
          notes: rejectionReason,
          revisionDueDate: wibDatePlusDays(REVISION_DUE_DAYS, new Date(this.now())),
        });
      } else if (await this.#allRequiredVerified(application, tx)) {
        applicationStatus = await this.#move(application, S.CREDIT_SCORING, tx, {
          actorRole: ACTOR_ROLE.SYSTEM,
          notes: 'Seluruh dokumen wajib terverifikasi',
        });
        await recordCreditScore(
          { application: { ...application, status: S.CREDIT_SCORING }, actorRole: ACTOR_ROLE.SYSTEM, tx },
          { ...this, dsrLimitPercent: params.dsrLimitPercent }
        );
        applicationStatus = S.UNDER_REVIEW;
      }

      return { ...documentView(updated), applicationStatus };
    });
  }

  /**
   * J5. Nasabah menyatakan perbaikan selesai. Setiap dokumen yang diminta
   * harus sudah diunggah ulang SESUDAH permintaannya dibuat.
   */
  async submitRevision({ actor, applicationsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application || !application.isOwnedBy(actor.appUsersId)) {
      throw new NotFoundError('Pengajuan tidak ditemukan.');
    }
    if (application.status !== S.DOCUMENT_REVISION) {
      throw new InvalidStateTransitionError(application.status, S.DOCUMENT_VERIFICATION);
    }

    const requested = (await this.revisionRequests?.listOpen(applicationsId)) ?? [];
    const latest = (await this.documents.listByApplication(applicationsId)).filter((doc) => doc.isLatest !== false);
    const missing = [
      ...new Set(
        requested
          .filter(
            (request) =>
              !latest.some(
                (doc) =>
                  doc.docType === request.docType &&
                  Date.parse(doc.uploadedAt) >= Date.parse(request.requestedAt)
              )
          )
          .map((request) => request.docType)
      ),
    ];
    if (missing.length > 0) throw new DocumentsIncompleteError(missing);

    return this.unitOfWork.run(async (tx) => {
      await this.revisionRequests?.resolveAll(applicationsId, tx);
      const status = await this.#move(application, S.DOCUMENT_VERIFICATION, tx, {
        actorId: actor.appUsersId,
        actorRole: ACTOR_ROLE.NASABAH,
        notes: 'Perbaikan dokumen dikirim',
      });
      return { applicationsId: application.applicationsId, status };
    });
  }

  /** Versi terbaru keempat dokumen wajib sudah VERIFIED. */
  async #allRequiredVerified(application, tx) {
    // tx diteruskan: dokumen yang baru saja diverifikasi di transaksi ini
    // belum terlihat dari koneksi lain.
    const verified = await this.documents.verifiedTypes(application.applicationsId, tx);
    const required = DOKUMEN_WAJIB[application.employmentStatus] ?? DOKUMEN_WAJIB.KARYAWAN_TETAP;
    return required.every((type) => verified.includes(type));
  }

  /**
   * Perpindahan status bersyarat + baris riwayat. Nol baris terpengaruh
   * berarti status sudah diubah request lain: transaksi dibatalkan (409),
   * kecuali ignoreRace (unggahan bersamaan yang sama-sama ingin memajukan).
   */
  async #move(application, to, tx, { actorId = null, actorRole, notes, revisionDueDate = null, ignoreRace = false }) {
    statusMachine.assertTransition(application.status, to);
    const moved = await this.applications.transitionStatus(
      application.applicationsId,
      application.status,
      to,
      statusMachine.requiresDecidedAt(to),
      tx,
      { revisionDueDate }
    );
    if (moved === 0) {
      if (ignoreRace) return application.status;
      throw new InvalidStateTransitionError(application.status, to);
    }
    await this.statusHistory.create(
      {
        applicationsId: application.applicationsId,
        fromStatus: application.status,
        toStatus: to,
        changedBy: actorId,
        actorRole,
        notes,
      },
      tx
    );
    return to;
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
 *
 * NASABAH (pemilik) juga boleh memakainya untuk memeriksa dokumennya sendiri
 * sebelum diperiksa petugas, dengan batasan:
 *   - hanya selama pengajuan masih menerima unggahan (UPLOADABLE_STATUSES),
 *     supaya hasilnya bisa ditindaklanjuti dengan unggah ulang;
 *   - hanya jenis dokumen yang dibaca AI (ASSISTED_DOCUMENT_TYPES);
 *   - tidak menulis apa pun (profil identitas hanya diisi dari pemeriksaan staf);
 *   - respons diringkas oleh rules/applicantDocumentCheck.js: tanpa nilai hasil
 *     baca (NIK, angka gaji), tanpa persen selisih, tanpa saran untuk staf.
 */
  async assistDocumentVerification({ actor, applicationsId, documentsId }) {
    // Diperiksa sebelum query apa pun: tidak ada gunanya membaca dokumen dari
    // disk hanya untuk gagal di langkah terakhir karena API key belum diisi.
    if (!this.documentExtractionService) {
      throw new AiUnavailableError();
    }

    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    // Pengajuan milik nasabah lain -> 404, sama seperti endpoint dokumen lain.
    if (actor) application.assertVisibleTo(actor);
    const applicantView = Boolean(actor?.isNasabah?.());

    const document = await this.documents.findById(documentsId);
    if (!document || Number(document.applicationsId) !== Number(applicationsId)) {
      throw new NotFoundError('Dokumen tidak ditemukan.');
    }

    if (applicantView) {
      if (!ASSISTED_DOCUMENT_TYPES.includes(document.docType)) {
        throw new BusinessRuleError('Pemeriksaan otomatis belum tersedia untuk jenis dokumen ini.', {
          field: 'docType',
          docType: document.docType,
        });
      }
      if (!UPLOADABLE_STATUSES.includes(application.status)) {
        throw new BusinessRuleError(
          'Pemeriksaan dokumen hanya bisa dilakukan selama dokumen masih bisa diunggah ulang.',
          { status: application.status }
        );
      }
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

    if (applicantView) {
      return toApplicantDocumentCheck({
        document,
        findings,
        suggestion,
        confidence: extraction.confidence,
        canReupload: UPLOADABLE_STATUSES.includes(application.status),
      });
    }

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
   * OCR saat unggah: membaca berkas yang baru dipilih nasabah dan
   * mengembalikan hasil ekstraksinya untuk mengisi form. Tidak terikat ke
   * pengajuan dan tidak menyimpan apa pun: berkas hanya ada di memori selama
   * request (multer memoryStorage), tidak ditulis ke FileStorage maupun
   * database, dan hasil baca tidak disimpan ke profil. Berkas resminya tetap
   * diunggah lewat J1 saat form dikirim.
   */
  async extractUploadedDocument({ docType, file }) {
    if (!this.documentExtractionService) {
      throw new AiUnavailableError();
    }
    const extraction = await this.documentExtractionService.extract({
      buffer: file.buffer,
      mimeType: file.mimeType,
      docType,
    });
    return toUploadExtraction({ docType, extraction });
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
