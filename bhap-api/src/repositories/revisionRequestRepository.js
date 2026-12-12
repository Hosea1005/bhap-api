import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { RevisionRequest } from '../database/models/index.js';
import { now } from '../database/sql.js';

/**
 * Dokumen yang diminta diperbaiki (gry_revision_requests). Dibuat saat J4
 * menolak dokumen atau L1 REQUEST_REVISION, diselesaikan saat J5.
 */
class RevisionRequestRepository {
  #db = new BaseRepository();

  /** @param {{docType: string, reason: string}[]} items */
  async createMany(applicationsId, items, requestedBy, tx) {
    for (const item of items) {
      await this.#db.run(() =>
        RevisionRequest.create(
          {
            applicationsId,
            docType: item.docType,
            reason: String(item.reason).slice(0, 500),
            requestedBy,
          },
          BaseRepository.options(tx)
        )
      );
    }
  }

  /** Permintaan yang belum diselesaikan, terlama dulu. */
  async listOpen(applicationsId, tx) {
    const rows = await this.#db.run(() =>
      RevisionRequest.findAll({
        attributes: ['docType', 'reason', 'requestedAt'],
        where: { applicationsId, resolvedAt: null },
        order: [['requestedAt', 'ASC'], ['revisionRequestsId', 'ASC']],
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    return rows.map(plain);
  }

  async resolveAll(applicationsId, tx) {
    await this.#db.run(() =>
      RevisionRequest.update(
        { resolvedAt: now() },
        { where: { applicationsId, resolvedAt: null }, ...BaseRepository.options(tx) }
      )
    );
  }
}

export default RevisionRequestRepository;
