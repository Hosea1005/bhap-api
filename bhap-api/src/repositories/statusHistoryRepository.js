import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';
import { inboxCopyFor } from '../models/inboxNotification.js';

class StatusHistoryRepository {
  #db = new BaseRepository();
  #outbox;

  /** @param {{ outbox: import('./outboxRepository.js').default }} deps */
  constructor({ outbox }) {
    this.#outbox = outbox;
  }

  /**
   * Mencatat satu baris timeline.
   *
   * Perpindahan status (event kosong) juga mencatat event outbox (email) dan
   * notifikasi in-app di transaksi yang sama: satu tempat yang menjamin "tidak
   * ada perubahan status tanpa notifikasi", dan keduanya ikut batal kalau
   * transaksinya di-rollback.
   *
   * Baris aktivitas dokumen (event DOCUMENT_UPLOADED/VERIFIED/REJECTED) hanya
   * masuk timeline, dengan fromStatus = toStatus = status saat itu.
   *
   * @param {{applicationsId: number, fromStatus?: string|null, toStatus: string,
   *          changedBy?: number|null, notes?: string|null, actorRole?: string,
   *          event?: string|null, docType?: string|null}} entry
   */
  async create({ applicationsId, fromStatus, toStatus, changedBy, notes, actorRole, event, docType }, tx) {
    await this.#db.write(
      `INSERT INTO gry_status_history
         (applications_id, from_status, to_status, changed_by, notes, actor_role, event, doc_type)
       VALUES (:applicationsId, :fromStatus, :toStatus, :changedBy, :notes, :actorRole, :event, :docType)`,
      {
        applicationsId,
        fromStatus: fromStatus ?? null,
        toStatus,
        changedBy: changedBy ?? null,
        notes: notes ? String(notes).slice(0, 500) : null,
        actorRole: actorRole ?? null,
        event: event ?? null,
        docType: docType ?? null,
      },
      tx
    );
    if (event) return;

    await this.#outbox.addApplicationStatusChanged({ applicationsId, fromStatus, toStatus }, tx);
    await this.#addInboxNotification(applicationsId, toStatus, tx);
  }

  async #addInboxNotification(applicationsId, toStatus, tx) {
    const copy = inboxCopyFor(toStatus);
    if (!copy) return;
    await this.#db.write(
      `INSERT INTO gry_inbox_notifications (app_users_id, applications_id, type, title, body)
       SELECT a.app_users_id, a.applications_id, :type, :title,
              REPLACE(REPLACE(:body, '{no}', a.application_number), '{tgl}',
                      NVL(TO_CHAR(a.revision_due_date, 'FMDD Month YYYY', 'NLS_DATE_LANGUAGE=INDONESIAN'), '-'))
         FROM gry_applications a
        WHERE a.applications_id = :applicationsId`,
      { applicationsId, type: copy.type, title: copy.title, body: copy.body },
      tx
    );
  }

  /** Timeline M1, urut waktu naik. actorRole SYSTEM bila tanpa pelaku. */
  async listByApplication(applicationsId) {
    const result = await this.#db.read(
      `SELECT h.from_status, h.to_status, h.changed_at,
              u.name AS changed_by_name,
              COALESCE(h.actor_role, u.role, 'SYSTEM') AS actor_role,
              h.notes, h.event, h.doc_type
         FROM gry_status_history h
         LEFT JOIN gry_app_users u ON u.app_users_id = h.changed_by
        WHERE h.applications_id = :applicationsId
        ORDER BY h.changed_at ASC, h.status_history_id ASC`,
      { applicationsId }
    );
    return BaseRepository.all(result, (row) => {
      const r = toCamel(row);
      return {
        fromStatus: r.fromStatus ?? null,
        toStatus: r.toStatus,
        changedAt: r.changedAt,
        changedByName: r.changedByName ?? null,
        actorRole: r.actorRole,
        notes: r.notes ?? null,
        event: r.event ?? null,
        docType: r.docType ?? null,
      };
    });
  }
}

export default StatusHistoryRepository;
