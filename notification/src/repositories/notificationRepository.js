import { execute } from '../database/connection.js';

const CHANNEL_EMAIL = 'EMAIL';

const toRecord = (row) =>
  row && {
    notificationsId: row.NOTIFICATIONS_ID,
    eventId: row.EVENT_ID,
    status: row.STATUS,
    attempts: Number(row.ATTEMPTS),
  };

const isUniqueViolation = (error) => error?.errorNum === 1 || /ORA-00001/.test(error?.message ?? '');

/** Tabel gry_notifications (sql/01-notifications.sql). */
class NotificationRepository {
  async findByEvent(eventId, channel = CHANNEL_EMAIL) {
    const result = await execute(
      `SELECT notifications_id, event_id, status, attempts
         FROM gry_notifications WHERE event_id = :eventId AND channel = :channel`,
      { eventId, channel }
    );
    return toRecord(result.rows?.[0]) ?? null;
  }

  /**
   * Membuat baris PENDING. Kalau baris untuk event ini sudah ada (dua
   * konsumen menerima event yang sama bersamaan), mengembalikan yang ada.
   */
  async createPending({ eventId, eventType, template, recipientUserId, recipientEmail, subject, referenceId, traceId }) {
    try {
      await execute(
        `INSERT INTO gry_notifications
           (event_id, event_type, channel, template, recipient_user_id, recipient_email,
            subject, reference_id, trace_id)
         VALUES (:eventId, :eventType, :channel, :template, :recipientUserId, :recipientEmail,
                 :subject, :referenceId, :traceId)`,
        {
          eventId,
          eventType,
          channel: CHANNEL_EMAIL,
          template,
          recipientUserId,
          recipientEmail,
          subject: subject.slice(0, 200),
          referenceId: referenceId ?? null,
          traceId: traceId ?? null,
        }
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
    return this.findByEvent(eventId);
  }

  /**
   * Klaim hak mengirim: PENDING/FAILED, atau SENDING yang klaimnya sudah
   * kedaluwarsa, menjadi SENDING. Satu UPDATE bersyarat -- dari beberapa
   * konsumen yang mencoba bersamaan, tepat satu yang mendapat true.
   */
  async claim(notificationsId, leaseSeconds) {
    const result = await execute(
      `UPDATE gry_notifications
          SET status = 'SENDING',
              locked_until = SYSTIMESTAMP + NUMTODSINTERVAL(:lease, 'SECOND'),
              updated_at = SYSTIMESTAMP
        WHERE notifications_id = :id
          AND (status IN ('PENDING', 'FAILED')
               OR (status = 'SENDING' AND locked_until < SYSTIMESTAMP))`,
      { id: notificationsId, lease: leaseSeconds }
    );
    return result.rowsAffected === 1;
  }

  async markSent(notificationsId) {
    await execute(
      `UPDATE gry_notifications
          SET status = 'SENT', attempts = attempts + 1, sent_at = SYSTIMESTAMP,
              locked_until = NULL, last_error = NULL, updated_at = SYSTIMESTAMP
        WHERE notifications_id = :id`,
      { id: notificationsId }
    );
  }

  /** Percobaan gagal; kembali PENDING supaya retry berikutnya bisa mengklaim lagi. */
  async recordAttemptError(notificationsId, message) {
    await execute(
      `UPDATE gry_notifications
          SET status = 'PENDING', locked_until = NULL, attempts = attempts + 1,
              last_error = :message, updated_at = SYSTIMESTAMP
        WHERE notifications_id = :id`,
      { id: notificationsId, message: String(message ?? '').slice(0, 500) }
    );
  }

  /** Semua percobaan habis. Event-nya ada di DLQ untuk diperiksa/diputar ulang. */
  async markFailed(eventId, message) {
    await execute(
      `UPDATE gry_notifications
          SET status = 'FAILED', locked_until = NULL, last_error = :message,
              updated_at = SYSTIMESTAMP
        WHERE event_id = :eventId AND channel = :channel AND status <> 'SENT'`,
      { eventId, channel: CHANNEL_EMAIL, message: String(message ?? '').slice(0, 500) }
    );
  }
}

export default NotificationRepository;
