import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';

/**
 * Dokumen yang diminta diperbaiki (gry_revision_requests). Dibuat saat J4
 * menolak dokumen atau L1 REQUEST_REVISION, diselesaikan saat J5.
 */
class RevisionRequestRepository {
  #db = new BaseRepository();

  /** @param {{docType: string, reason: string}[]} items */
  async createMany(applicationsId, items, requestedBy, tx) {
    for (const item of items) {
      await this.#db.write(
        `INSERT INTO gry_revision_requests (applications_id, doc_type, reason, requested_by)
         VALUES (:applicationsId, :docType, :reason, :requestedBy)`,
        {
          applicationsId,
          docType: item.docType,
          reason: String(item.reason).slice(0, 500),
          requestedBy,
        },
        tx
      );
    }
  }

  /** Permintaan yang belum diselesaikan, terlama dulu. */
  async listOpen(applicationsId, tx) {
    const result = await this.#db.read(
      `SELECT doc_type, reason, requested_at
         FROM gry_revision_requests
        WHERE applications_id = :applicationsId AND resolved_at IS NULL
        ORDER BY requested_at ASC, revision_requests_id ASC`,
      { applicationsId },
      tx
    );
    return BaseRepository.all(result, toCamel);
  }

  async resolveAll(applicationsId, tx) {
    await this.#db.write(
      `UPDATE gry_revision_requests SET resolved_at = SYSTIMESTAMP
        WHERE applications_id = :applicationsId AND resolved_at IS NULL`,
      { applicationsId },
      tx
    );
  }
}

export default RevisionRequestRepository;
