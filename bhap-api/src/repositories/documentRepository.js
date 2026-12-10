import BaseRepository from '../database/BaseRepository.js';
import { toCamel, toBoolean, outNumber } from '../database/mapper.js';
import { DOCUMENT_STATUS } from '../constants.js';

/**
 * Dokumen pengajuan, dengan riwayat versi.
 *
 * Unggah ulang jenis yang sama tidak menimpa baris lama: versi lama ditandai
 * SUPERSEDED dan is_latest = 0, versi baru is_latest = 1. Verifikasi dan
 * kelengkapan selalu dihitung dari versi terbaru saja.
 *
 * Tidak ada ON DELETE CASCADE di schema ini: pembatalan pengajuan adalah
 * perubahan status, bukan penghapusan baris.
 */

const SELECT = `
  SELECT d.documents_id, d.applications_id, d.doc_type, d.file_url, d.file_name,
         d.file_size, d.mime_type, d.verification_status, d.verified_by, d.verified_at,
         d.rejection_reason, d.uploaded_at, d.is_latest,
         v.name AS verified_by_name
    FROM gry_documents d
    LEFT JOIN gry_app_users v ON v.app_users_id = d.verified_by`;

function toDocument(row) {
  const r = toCamel(row);
  return { ...r, verifiedByName: r.verifiedByName ?? null, isLatest: toBoolean(r.isLatest) ?? true };
}

class DocumentRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit.
   */
  async findById(id, tx) {
    const result = await this.#db.read(`${SELECT} WHERE d.documents_id = :id`, { id }, tx);
    return BaseRepository.first(result, toDocument);
  }

  /** Semua versi; terbaru dulu per jenis. fileUrl dibuang di presenter. */
  async listByApplication(applicationsId) {
    const result = await this.#db.read(
      `${SELECT}
        WHERE d.applications_id = :applicationsId
        ORDER BY d.doc_type ASC, d.is_latest DESC, d.uploaded_at DESC, d.documents_id DESC`,
      { applicationsId }
    );
    return BaseRepository.all(result, toDocument);
  }

  /** Versi terbaru per jenis, dengan id tertentu. Dipakai ajukan ulang. */
  async findLatestByIds(applicationsId, ids, tx) {
    if (!ids.length) return [];
    const binds = { applicationsId };
    const names = ids.map((id, index) => {
      binds[`id${index}`] = id;
      return `:id${index}`;
    });
    const result = await this.#db.read(
      `${SELECT}
        WHERE d.applications_id = :applicationsId
          AND d.is_latest = 1
          AND d.documents_id IN (${names.join(', ')})`,
      binds,
      tx
    );
    return BaseRepository.all(result, toDocument);
  }

  /**
   * Menyimpan versi baru. Versi lama jenis yang sama ditandai SUPERSEDED
   * lebih dulu, di transaksi yang sama.
   */
  async create(data, tx) {
    await this.#db.write(
      `UPDATE gry_documents
          SET is_latest = 0,
              verification_status = '${DOCUMENT_STATUS.SUPERSEDED}'
        WHERE applications_id = :applicationsId
          AND doc_type = :docType
          AND is_latest = 1`,
      { applicationsId: data.applicationsId, docType: data.docType },
      tx
    );

    const result = await this.#db.write(
      `INSERT INTO gry_documents
         (applications_id, doc_type, file_url, file_name, file_size, mime_type,
          verification_status, verified_by, verified_at, is_latest)
       VALUES (:applicationsId, :docType, :fileUrl, :fileName, :fileSize, :mimeType,
               :verificationStatus, :verifiedBy,
               CASE WHEN :verifiedBy IS NULL THEN NULL ELSE SYSTIMESTAMP END, 1)
       RETURNING documents_id INTO :id`,
      {
        applicationsId: data.applicationsId,
        docType: data.docType,
        fileUrl: data.fileUrl,
        fileName: data.fileName ? String(data.fileName).slice(0, 255) : null,
        fileSize: data.fileSize ?? null,
        mimeType: data.mimeType ?? null,
        verificationStatus: data.verificationStatus ?? DOCUMENT_STATUS.PENDING,
        verifiedBy: data.verifiedBy ?? null,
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
        // ck_gry_documents_reason mewajibkan alasan saat REJECTED; dikosongkan
        // saat VERIFIED supaya alasan lama tidak tertinggal.
        rejectionReason:
          verificationStatus === DOCUMENT_STATUS.REJECTED ? rejectionReason : null,
      },
      tx
    );
    return this.findById(id, tx);
  }

  /**
   * Jenis dokumen (versi terbaru) yang sudah VERIFIED. Dasar penjagaan
   * sebelum scoring. tx WAJIB diisi bila dipanggil setelah verify() di
   * transaksi yang sama.
   */
  async verifiedTypes(applicationsId, tx) {
    const result = await this.#db.read(
      `SELECT DISTINCT doc_type
         FROM gry_documents
        WHERE applications_id = :applicationsId
          AND is_latest = 1
          AND verification_status = 'VERIFIED'`,
      { applicationsId },
      tx
    );
    return BaseRepository.all(result, (row) => toCamel(row).docType);
  }

  /** Jenis dokumen yang versi terbarunya diunggah sesudah waktu tertentu. */
  async typesUploadedSince(applicationsId, since, tx) {
    const result = await this.#db.read(
      `SELECT DISTINCT doc_type
         FROM gry_documents
        WHERE applications_id = :applicationsId
          AND is_latest = 1
          AND uploaded_at >= TO_TIMESTAMP(:since, 'YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"')`,
      // Dikirim sebagai teks UTC: bind objek Date memakai zona lokal proses Node,
      // sedangkan kolom TIMESTAMP menyimpan jam UTC.
      { applicationsId, since: new Date(since).toISOString() },
      tx
    );
    return BaseRepository.all(result, (row) => toCamel(row).docType);
  }
}

export default DocumentRepository;
