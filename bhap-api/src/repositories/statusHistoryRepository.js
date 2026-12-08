import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';

class StatusHistoryRepository {
  #db = new BaseRepository();
  #outbox;

  /** @param {{ outbox: import('./outboxRepository.js').default }} deps */
  constructor({ outbox }) {
    this.#outbox = outbox;
  }

  /**
   * Mencatat perubahan status DAN event outbox-nya di transaksi yang sama.
   *
   * Setiap perubahan status pengajuan memang selalu lewat sini, jadi ini satu
   * tempat yang menjamin "tidak ada perubahan status tanpa event" -- dan
   * sebaliknya, karena keduanya ikut batal kalau transaksinya di-rollback.
   */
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
    await this.#outbox.addApplicationStatusChanged({ applicationsId, fromStatus, toStatus }, tx);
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

export default StatusHistoryRepository;
