'use strict';

const BaseRepository = require('../database/BaseRepository');
const { toCamel, parseJsonColumn, outNumber } = require('../database/mapper');
const {
  DocumentRepository,
  ScoreRepository,
  StatusHistoryRepository,
  ApprovalRepository,
} = require('../../domain/ports');
const { DOCUMENT_STATUS } = require('../../domain/constants');

/**
 * Empat tabel anak dari gry_applications: dokumen, skor, riwayat status, dan
 * keputusan. Semuanya ditulis di dalam transaksi yang dibuka use case, jadi
 * setiap metode tulis menerima `tx`.
 *
 * Tidak ada ON DELETE CASCADE di schema ini. Konsekuensinya: menghapus
 * pengajuan berarti menghapus keempat tabel ini lebih dulu secara berurutan.
 * Itu salah satu alasan API tidak menyediakan DELETE pengajuan sama sekali --
 * pembatalan adalah perubahan status, bukan penghapusan baris.
 */

const DOC_COLUMNS = `
  documents_id, applications_id, doc_type, file_url, file_size, mime_type,
  verification_status, verified_by, verified_at, rejection_reason, uploaded_at`;

class OracleDocumentRepository extends DocumentRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${DOC_COLUMNS} FROM gry_documents WHERE documents_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toCamel);
  }

  async listByApplication(applicationsId) {
    const result = await this.#db.read(
      `SELECT d.documents_id, d.applications_id, d.doc_type, d.file_size,
              d.mime_type, d.verification_status, d.verified_by, d.verified_at,
              d.rejection_reason, d.uploaded_at,
              v.name AS verified_by_name
         FROM gry_documents d
         LEFT JOIN gry_app_users v ON v.app_users_id = d.verified_by
        WHERE d.applications_id = :applicationsId
        ORDER BY d.doc_type ASC, d.documents_id ASC`,
      { applicationsId }
    );
    // file_url sengaja TIDAK ikut. Itu kunci internal penyimpanan, bukan URL
    // yang bisa dibuka browser; berkas hanya keluar lewat endpoint unduh
    // yang memeriksa token dan kepemilikan lebih dulu.
    return BaseRepository.all(result, toCamel);
  }

  async create(data, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_documents
         (applications_id, doc_type, file_url, file_size, mime_type)
       VALUES (:applicationsId, :docType, :fileUrl, :fileSize, :mimeType)
       RETURNING documents_id INTO :id`,
      {
        applicationsId: data.applicationsId,
        docType: data.docType,
        fileUrl: data.fileUrl,
        fileSize: data.fileSize ?? null,
        mimeType: data.mimeType ?? null,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async verify(id, { verificationStatus, verifiedBy, rejectionReason }, tx) {
    await this.#db.write(
      `UPDATE gry_documents
          SET verification_status = :verificationStatus,
              verified_by = :verifiedBy,
              verified_at = SYSTIMESTAMP,
              rejection_reason = :rejectionReason
        WHERE documents_id = :id`,
      {
        id,
        verificationStatus,
        verifiedBy,
        // ck_gry_documents_reason mewajibkan alasan terisi saat REJECTED, dan
        // dikosongkan saat VERIFIED supaya alasan penolakan lama tidak
        // tertinggal di baris yang sudah disetujui.
        rejectionReason:
          verificationStatus === DOCUMENT_STATUS.REJECTED ? rejectionReason : null,
      },
      tx
    );
    return this.findById(id, tx);
  }

  /**
   * Jenis dokumen berbeda yang sudah VERIFIED. Dasar penjagaan sebelum scoring.
   *
   * tx WAJIB diisi bila dipanggil setelah verify() di transaksi yang sama:
   * tanpa itu dokumen yang baru saja diverifikasi belum terlihat, sehingga
   * pengajuan tidak pernah maju ke CREDIT_SCORING pada dokumen terakhir.
   */
  async verifiedTypes(applicationsId, tx) {
    const result = await this.#db.read(
      `SELECT DISTINCT doc_type
         FROM gry_documents
        WHERE applications_id = :applicationsId
          AND verification_status = 'VERIFIED'`,
      { applicationsId },
      tx
    );
    return BaseRepository.all(result, (row) => toCamel(row).docType);
  }
}

class OracleScoreRepository extends ScoreRepository {
  #db = new BaseRepository();

  async create({ applicationsId, score, riskTier, breakdown, ruleVersion }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_scores
         (applications_id, score, risk_tier, breakdown_json, rule_version)
       VALUES (:applicationsId, :score, :riskTier, :breakdownJson, :ruleVersion)
       RETURNING scores_id INTO :id`,
      {
        applicationsId,
        score,
        riskTier,
        breakdownJson: JSON.stringify(breakdown),
        ruleVersion,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT scores_id, applications_id, score, risk_tier, breakdown_json,
              rule_version, calculated_at
         FROM gry_scores WHERE scores_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toScore);
  }

  /**
   * Skor terbaru. Perhitungan ulang menambah baris baru, tidak menimpa:
   * riwayat skor adalah bagian dari jejak audit, dan pertanyaan "kenapa
   * pengajuan ini dapat 76" harus tetap bisa dijawab setelah bobot aturan
   * diubah.
   */
  async findLatestByApplication(applicationsId) {
    const result = await this.#db.read(
      `SELECT scores_id, applications_id, score, risk_tier, breakdown_json,
              rule_version, calculated_at
         FROM gry_scores
        WHERE applications_id = :applicationsId
        ORDER BY calculated_at DESC, scores_id DESC
        FETCH FIRST 1 ROWS ONLY`,
      { applicationsId }
    );
    return BaseRepository.first(result, toScore);
  }
}

function toScore(row) {
  const r = toCamel(row);
  return {
    scoresId: r.scoresId,
    applicationsId: r.applicationsId,
    score: r.score,
    // risk_tier, bukan risk_level. Kolomnya memang bernama tier.
    riskTier: r.riskTier,
    ruleVersion: r.ruleVersion,
    calculatedAt: r.calculatedAt,
    // CLOB sudah kembali sebagai string berkat fetchAsString di oracle.js.
    breakdown: parseJsonColumn(r.breakdownJson, {}),
  };
}

class OracleStatusHistoryRepository extends StatusHistoryRepository {
  #db = new BaseRepository();

  async create({ applicationsId, fromStatus, toStatus, changedBy, notes }, tx) {
    await this.#db.write(
      `INSERT INTO gry_status_history
         (applications_id, from_status, to_status, changed_by, notes)
       VALUES (:applicationsId, :fromStatus, :toStatus, :changedBy, :notes)`,
      {
        applicationsId,
        fromStatus: fromStatus ?? null,
        toStatus,
        changedBy: changedBy ?? null,
        notes: notes ?? null,
      },
      tx
    );
  }

  async listByApplication(applicationsId) {
    const result = await this.#db.read(
      `SELECT h.status_history_id, h.applications_id, h.from_status, h.to_status,
              h.changed_by, h.notes, h.changed_at,
              u.name AS changed_by_name
         FROM gry_status_history h
         LEFT JOIN gry_app_users u ON u.app_users_id = h.changed_by
        WHERE h.applications_id = :applicationsId
        ORDER BY h.changed_at ASC, h.status_history_id ASC`,
      { applicationsId }
    );
    // changed_by_name ikut dikirim: nasabah tidak punya akses ke /users/:id,
    // jadi id saja membuat kolom itu tidak bisa ditampilkan.
    return BaseRepository.all(result, toCamel);
  }
}

class OracleApprovalRepository extends ApprovalRepository {
  #db = new BaseRepository();

  async create({ applicationsId, reviewerId, action, notes }, tx) {
    await this.#db.write(
      `INSERT INTO gry_approvals (applications_id, reviewer_id, action, notes)
       VALUES (:applicationsId, :reviewerId, :action, :notes)`,
      { applicationsId, reviewerId, action, notes: notes ?? null },
      tx
    );
  }

  async listByApplication(applicationsId) {
    const result = await this.#db.read(
      `SELECT v.approvals_id, v.applications_id, v.reviewer_id, v.action,
              v.notes, v.created_at,
              u.name AS reviewer_name
         FROM gry_approvals v
         JOIN gry_app_users u ON u.app_users_id = v.reviewer_id
        WHERE v.applications_id = :applicationsId
        ORDER BY v.created_at ASC, v.approvals_id ASC`,
      { applicationsId }
    );
    return BaseRepository.all(result, toCamel);
  }
}

module.exports = {
  OracleDocumentRepository,
  OracleScoreRepository,
  OracleStatusHistoryRepository,
  OracleApprovalRepository,
};
