import { randomUUID } from 'node:crypto';

import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';
import { currentTraceId } from '../utils/requestContext.js';

/** Nama event yang dikirim ke RabbitMQ (juga routing key-nya). */
const EVENT_TYPES = Object.freeze({
  APPLICATION_STATUS_CHANGED: 'application.status_changed',
});

/**
 * Tabel gry_outbox_events (sql/11-outbox.sql). Lihat komentar di skrip itu
 * untuk alasan pola outbox.
 */
class OutboxRepository {
  #db = new BaseRepository();

  /**
   * Mencatat event perubahan status pengajuan. WAJIB dipanggil dengan tx yang
   * sama dengan perubahan statusnya -- itu inti pola outbox.
   *
   * Payload dibangun di database (INSERT ... SELECT) dari baris pengajuan dan
   * akun pemohon, sehingga tidak perlu pembacaan terpisah. Catatan staf
   * (notes) sengaja TIDAK ikut: bisa memuat alasan penolakan yang sensitif,
   * dan event ini berakhir di email.
   */
  async addApplicationStatusChanged({ applicationsId, fromStatus, toStatus }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_outbox_events (event_id, event_type, trace_id, payload)
       SELECT :eventId, :eventType, :traceId,
              JSON_OBJECT(
                'applicationsId'    VALUE a.applications_id,
                'applicationNumber' VALUE a.application_number,
                'fromStatus'        VALUE CAST(:fromStatus AS VARCHAR2(30)),
                'toStatus'          VALUE CAST(:toStatus AS VARCHAR2(30)),
                'revisionDueDate'   VALUE TO_CHAR(a.revision_due_date, 'YYYY-MM-DD'),
                'applicant'         VALUE JSON_OBJECT(
                                      'appUsersId' VALUE u.app_users_id,
                                      'name'       VALUE u.name,
                                      'email'      VALUE u.email
                                    )
                NULL ON NULL
                RETURNING CLOB)
         FROM gry_applications a
         JOIN gry_app_users u ON u.app_users_id = a.app_users_id
        WHERE a.applications_id = :applicationsId`,
      {
        eventId: randomUUID(),
        eventType: EVENT_TYPES.APPLICATION_STATUS_CHANGED,
        traceId: currentTraceId(),
        applicationsId,
        fromStatus: fromStatus ?? null,
        toStatus,
      },
      tx
    );
    // Nol baris berarti pengajuannya tidak ada -- bug pemanggil. Melempar
    // membatalkan transaksi, jadi tidak ada perubahan status tanpa event.
    if (result.rowsAffected !== 1) {
      throw new Error(`Event outbox tidak tercatat: pengajuan ${applicationsId} tidak ditemukan.`);
    }
  }

  /**
   * Mengambil dan MENGUNCI event yang belum terkirim, urut dari yang terlama.
   * SKIP LOCKED: kalau bhap-api berjalan lebih dari satu instance, setiap
   * relay mengambil baris yang berbeda. Kunci bertahan sampai tx di-commit.
   */
  async lockPending(limit, tx) {
    const result = await tx.connection.execute(
      `SELECT outbox_events_id, event_id, event_type, payload, trace_id, created_at, attempts
         FROM gry_outbox_events
        WHERE published_at IS NULL
        ORDER BY outbox_events_id
          FOR UPDATE SKIP LOCKED`,
      {},
      { maxRows: limit, autoCommit: false }
    );
    return BaseRepository.all(result, toCamel);
  }

  async markPublished(outboxEventsId, tx) {
    await this.#db.write(
      `UPDATE gry_outbox_events
          SET published_at = SYSTIMESTAMP, attempts = attempts + 1, last_error = NULL
        WHERE outbox_events_id = :id`,
      { id: outboxEventsId },
      tx
    );
  }

  async markFailed(outboxEventsId, message, tx) {
    await this.#db.write(
      `UPDATE gry_outbox_events
          SET attempts = attempts + 1, last_error = :message
        WHERE outbox_events_id = :id`,
      { id: outboxEventsId, message: String(message ?? '').slice(0, 500) },
      tx
    );
  }
}

export { EVENT_TYPES };
export default OutboxRepository;
