'use strict';

const BaseRepository = require('../../database/oracle/BaseRepository');
const { toCamel, outNumber } = require('../../database/oracle/mapper');
const { DocumentRepository } = require('../../../domain/repositories');
const { DOCUMENT_STATUS } = require('../../../domain/constants');

/**
 * Salah satu dari empat tabel anak gry_applications (bersama skor, riwayat
 * status, dan keputusan). Semuanya ditulis di dalam transaksi yang dibuka use
 * case, jadi setiap metode tulis menerima `tx`.
 *
 * Tidak ada ON DELETE CASCADE di schema ini. Konsekuensinya: menghapus
 * pengajuan berarti menghapus keempat tabel itu lebih dulu secara berurutan.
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

  /** REJECTED dibiarkan: alasan penolakannya masih berlaku bagi nasabah. */
  async resetVerification(applicationsId, tx) {
    await this.#db.write(
      `UPDATE gry_documents
          SET verification_status = 'PENDING',
              verified_by = NULL,
              verified_at = NULL
        WHERE applications_id = :applicationsId
          AND verification_status = 'VERIFIED'`,
      { applicationsId },
      tx
    );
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

module.exports = OracleDocumentRepository;
