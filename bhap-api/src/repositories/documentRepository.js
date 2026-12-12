import BaseRepository from '../database/BaseRepository.js';
import { plain, toBoolean } from '../database/mapper.js';
import { AppUser, Document } from '../database/models/index.js';
import { Op, now, toTimestampUtc } from '../database/sql.js';
import pii from '../database/pii.js';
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

const ATTRIBUTES = [
  'documentsId', 'applicationsId', 'docType', 'fileUrl', 'fileName', 'fileSize', 'mimeType',
  'verificationStatus', 'verifiedBy', 'verifiedAt', 'rejectionReason', 'uploadedAt', 'isLatest',
];

// LEFT JOIN ke verifikator untuk namanya.
const WITH_VERIFIER = [{ model: AppUser, as: 'verifier', attributes: ['name'], required: false }];

function toDocument(row) {
  const { verifier, ...r } = plain(row);
  return { ...r, verifiedByName: pii().decrypt(verifier?.name ?? null), isLatest: toBoolean(r.isLatest) ?? true };
}

class DocumentRepository {
  #db = new BaseRepository();

  /** Baris dokumen beserta nama verifikator. */
  #find(where, { order, tx } = {}) {
    return this.#db.run(() =>
      Document.findAll({
        attributes: ATTRIBUTES,
        include: WITH_VERIFIER,
        where,
        order,
        raw: true,
        nest: true,
        ...BaseRepository.options(tx),
      })
    );
  }

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit.
   */
  async findById(id, tx) {
    const [row] = await this.#find({ documentsId: id }, { tx });
    return row ? toDocument(row) : null;
  }

  /** Semua versi; terbaru dulu per jenis. fileUrl dibuang di presenter. */
  async listByApplication(applicationsId) {
    const rows = await this.#find(
      { applicationsId },
      { order: [['docType', 'ASC'], ['isLatest', 'DESC'], ['uploadedAt', 'DESC'], ['documentsId', 'DESC']] }
    );
    return rows.map(toDocument);
  }

  /** Versi terbaru per jenis, dengan id tertentu. Dipakai ajukan ulang. */
  async findLatestByIds(applicationsId, ids, tx) {
    if (!ids.length) return [];
    const rows = await this.#find({ applicationsId, isLatest: 1, documentsId: { [Op.in]: ids } }, { tx });
    return rows.map(toDocument);
  }

  /**
   * Menyimpan versi baru. Versi lama jenis yang sama ditandai SUPERSEDED
   * lebih dulu, di transaksi yang sama.
   */
  async create(data, tx) {
    await this.#db.run(() =>
      Document.update(
        { isLatest: 0, verificationStatus: DOCUMENT_STATUS.SUPERSEDED },
        { where: { applicationsId: data.applicationsId, docType: data.docType, isLatest: 1 }, ...BaseRepository.options(tx) }
      )
    );

    const verifiedBy = data.verifiedBy ?? null;
    const created = await this.#db.run(() =>
      Document.create(
        {
          applicationsId: data.applicationsId,
          docType: data.docType,
          fileUrl: data.fileUrl,
          fileName: data.fileName ? String(data.fileName).slice(0, 255) : null,
          fileSize: data.fileSize ?? null,
          mimeType: data.mimeType ?? null,
          verificationStatus: data.verificationStatus ?? DOCUMENT_STATUS.PENDING,
          verifiedBy,
          verifiedAt: verifiedBy === null ? null : now(),
          isLatest: 1,
        },
        BaseRepository.options(tx)
      )
    );
    return this.findById(created.documentsId, tx);
  }

  async verify(id, { verificationStatus, verifiedBy, rejectionReason }, tx) {
    await this.#db.run(() =>
      Document.update(
        {
          verificationStatus,
          verifiedBy,
          verifiedAt: now(),
          // ck_gry_documents_reason mewajibkan alasan saat REJECTED; dikosongkan
          // saat VERIFIED supaya alasan lama tidak tertinggal.
          rejectionReason: verificationStatus === DOCUMENT_STATUS.REJECTED ? rejectionReason : null,
        },
        { where: { documentsId: id }, ...BaseRepository.options(tx) }
      )
    );
    return this.findById(id, tx);
  }

  /** Jenis dokumen (versi terbaru) yang memenuhi syarat, tanpa duplikat. */
  async #latestTypes(applicationsId, where, tx) {
    const rows = await this.#db.run(() =>
      Document.findAll({
        attributes: ['docType'],
        where: { applicationsId, isLatest: 1, ...where },
        group: ['docType'],
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    return rows.map((row) => row.docType);
  }

  /**
   * Jenis dokumen (versi terbaru) yang sudah VERIFIED. Dasar penjagaan
   * sebelum scoring. tx WAJIB diisi bila dipanggil setelah verify() di
   * transaksi yang sama.
   */
  async verifiedTypes(applicationsId, tx) {
    return this.#latestTypes(applicationsId, { verificationStatus: DOCUMENT_STATUS.VERIFIED }, tx);
  }

  /** Jenis dokumen yang versi terbarunya diunggah sesudah waktu tertentu. */
  async typesUploadedSince(applicationsId, since, tx) {
    // Dikirim sebagai teks UTC: objek Date memakai zona lokal proses Node,
    // sedangkan kolom TIMESTAMP menyimpan jam UTC.
    return this.#latestTypes(applicationsId, { uploadedAt: { [Op.gte]: toTimestampUtc(since) } }, tx);
  }
}

export default DocumentRepository;
