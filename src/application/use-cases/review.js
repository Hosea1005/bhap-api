'use strict';

const statusMachine = require('../../domain/services/statusMachine');
const Application = require('../../domain/entities/Application');
const { scoreApplication } = require('../../domain/services/creditScoring');
const {
  NotFoundError,
  BusinessRuleError,
  DocumentsIncompleteError,
  InvalidStateTransitionError,
  ValidationError,
} = require('../../domain/errors');
const {
  APPLICATION_STATUS,
  DOCUMENT_STATUS,
  DOKUMEN_WAJIB,
} = require('../../domain/constants');

/**
 * Alur peninjauan: unggah dan verifikasi dokumen, credit scoring, keputusan.
 *
 * Ini bagian yang paling berisiko ditulis salah, karena hampir setiap langkah
 * mengubah lebih dari satu tabel. Pola transaksinya mengikuti 06-transaksi.sql
 * Skenario A: UPDATE bersyarat lebih dulu, periksa jumlah baris terpengaruh,
 * baru lanjut ke INSERT -- dan batalkan semuanya kalau syaratnya tidak
 * terpenuhi.
 */

// ------------------------------------------------------------------ dokumen

class UploadDocument {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   documents: import('../../domain/ports').DocumentRepository,
   *   statusHistory: import('../../domain/ports').StatusHistoryRepository,
   *   fileStorage: import('../../domain/ports').FileStorage,
   *   unitOfWork: import('../../domain/ports').UnitOfWork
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

class ListDocuments {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   documents: import('../../domain/ports').DocumentRepository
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
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   documents: import('../../domain/ports').DocumentRepository,
   *   fileStorage: import('../../domain/ports').FileStorage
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

class VerifyDocument {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   documents: import('../../domain/ports').DocumentRepository,
   *   statusHistory: import('../../domain/ports').StatusHistoryRepository,
   *   unitOfWork: import('../../domain/ports').UnitOfWork
   * }} deps
   */
  constructor({ applications, documents, statusHistory, unitOfWork }) {
    this.applications = applications;
    this.documents = documents;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
  }

  async execute({ actor, applicationsId, documentsId, verificationStatus, rejectionReason }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');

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

      // Begitu seluruh dokumen wajib terverifikasi, pengajuan maju sendiri ke
      // CREDIT_SCORING. Tanpa ini, staf harus menekan tombol tambahan yang
      // tidak menambah keputusan apa pun.
      if (
        verificationStatus === DOCUMENT_STATUS.VERIFIED &&
        application.status === APPLICATION_STATUS.DOCUMENT_VERIFICATION
      ) {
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
          }
        }
      }

      return updated;
    });
  }
}

// ------------------------------------------------------------------ scoring

class RunCreditScoring {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   documents: import('../../domain/ports').DocumentRepository,
   *   scores: import('../../domain/ports').ScoreRepository,
   *   statusHistory: import('../../domain/ports').StatusHistoryRepository,
   *   unitOfWork: import('../../domain/ports').UnitOfWork,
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

    // Tanpa penjagaan ini, skor bisa dihitung atas penghasilan yang belum
    // diverifikasi siapa pun.
    const verified = await this.documents.verifiedTypes(applicationsId);
    const required = DOKUMEN_WAJIB[application.employmentStatus] ?? [];
    const missing = required.filter((type) => !verified.includes(type));
    if (missing.length > 0) {
      throw new DocumentsIncompleteError(missing);
    }

    const result = scoreApplication({
      monthlyInstallment: application.monthlyInstallment,
      existingInstallment: application.existingInstallment,
      monthlyIncome: application.monthlyIncome,
      dpPercentage: application.dpPercentage,
      employmentStatus: application.employmentStatus,
      employmentDurationMonths: application.employmentDurationMonths,
      ageYears: Application.ageYears(application.birthDate),
      dsrLimitPercent: this.dsrLimitPercent,
      ruleVersion: this.ruleVersion,
    });

    return this.unitOfWork.run(async (tx) => {
      // Perhitungan ulang menambah baris baru, tidak menimpa. Riwayat skor
      // adalah bagian dari jejak audit: pertanyaan "kenapa pengajuan ini dapat
      // 76" harus tetap bisa dijawab setelah bobot aturan diubah, dan itulah
      // guna rule_version yang ikut disimpan.
      const score = await this.scores.create(
        {
          applicationsId,
          score: result.score,
          riskTier: result.riskTier,
          breakdown: result.breakdown,
          ruleVersion: result.ruleVersion,
        },
        tx
      );

      if (application.status === APPLICATION_STATUS.CREDIT_SCORING) {
        const to = APPLICATION_STATUS.UNDER_REVIEW;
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
              notes: `Skor ${result.score} (${result.riskTier})`,
            },
            tx
          );
        }
      }

      return score;
    });
  }
}

class GetLatestScore {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   scores: import('../../domain/ports').ScoreRepository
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

// ---------------------------------------------------------------- keputusan

/**
 * Satu request, tiga tabel: gry_applications, gry_approvals, gry_status_history.
 *
 * Urutannya mengikuti 06-transaksi.sql Skenario A dan tidak boleh ditukar:
 * UPDATE bersyarat lebih dulu, periksa jumlah baris, baru INSERT. Kalau
 * UPDATE menghasilkan nol baris dan prosesnya tetap dilanjutkan, satu
 * pengajuan bisa punya dua baris keputusan dan dua riwayat -- data rusak tanpa
 * satu pun pesan error.
 */
class DecideApplication {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   approvals: import('../../domain/ports').ApprovalRepository,
   *   statusHistory: import('../../domain/ports').StatusHistoryRepository,
   *   unitOfWork: import('../../domain/ports').UnitOfWork
   * }} deps
   */
  constructor({ applications, approvals, statusHistory, unitOfWork }) {
    this.applications = applications;
    this.approvals = approvals;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
  }

  async execute({ actor, applicationsId, action, notes }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');

    const to = statusMachine.statusForAction(action);
    statusMachine.assertTransition(application.status, to);

    const setDecidedAt = statusMachine.requiresDecidedAt(to);
    const from = application.status;

    return this.unitOfWork.run(async (tx) => {
      const moved = await this.applications.transitionStatus(
        applicationsId,
        from,
        to,
        setDecidedAt,
        tx
      );

      // Nol baris berarti ada staf lain yang mendahului. Melempar di sini
      // membatalkan seluruh transaksi lewat UnitOfWork -- tidak ada baris
      // keputusan maupun riwayat yang tertinggal.
      if (moved === 0) {
        throw new InvalidStateTransitionError(from, to);
      }

      await this.approvals.create(
        { applicationsId, reviewerId: actor.appUsersId, action, notes },
        tx
      );

      await this.statusHistory.create(
        {
          applicationsId,
          fromStatus: from,
          toStatus: to,
          changedBy: actor.appUsersId,
          notes,
        },
        tx
      );

      // tx diteruskan: tanpa itu pembacaan memakai koneksi lain dan
      // mengembalikan status lama, karena transaksi ini belum di-commit.
      return this.applications.findById(applicationsId, tx);
    });
  }
}

module.exports = {
  UploadDocument,
  ListDocuments,
  DownloadDocument,
  VerifyDocument,
  RunCreditScoring,
  GetLatestScore,
  DecideApplication,
};
