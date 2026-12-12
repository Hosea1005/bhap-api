import { Op, Sequelize } from 'sequelize';

import Notification from '../database/models/Notification.js';

/** ck_gry_notifications_channel (sql/03-push-channel.sql). */
const CHANNELS = Object.freeze({ EMAIL: 'EMAIL', PUSH: 'PUSH' });

// Jam database, bukan jam proses Node.
const now = () => Sequelize.literal('SYSTIMESTAMP');
const plusAttempt = () => Sequelize.literal('ATTEMPTS + 1');

const toRecord = (row) =>
  row && {
    notificationsId: row.notificationsId,
    eventId: row.eventId,
    status: row.status,
    attempts: Number(row.attempts),
  };

// Sequelize membungkus ORA-00001 sebagai UniqueConstraintError.
const isUniqueViolation = (error) =>
  error?.name === 'SequelizeUniqueConstraintError' ||
  error?.original?.errorNum === 1 ||
  error?.errorNum === 1;

/**
 * Tabel gry_notifications (sql/01 dan 03), lewat model Sequelize. Satu baris
 * per event per saluran (EMAIL / PUSH).
 */
class NotificationRepository {
  async findByEvent(eventId, channel = CHANNELS.EMAIL) {
    const row = await Notification.findOne({
      attributes: ['notificationsId', 'eventId', 'status', 'attempts'],
      where: { eventId, channel },
      raw: true,
    });
    return toRecord(row) ?? null;
  }

  /**
   * Membuat baris PENDING. Kalau baris untuk event dan saluran ini sudah ada
   * (dua konsumen menerima event yang sama bersamaan), mengembalikan yang ada.
   * recipientEmail kosong untuk PUSH.
   */
  async createPending({
    eventId,
    eventType,
    channel = CHANNELS.EMAIL,
    template,
    recipientUserId,
    recipientEmail,
    subject,
    referenceId,
    traceId,
  }) {
    try {
      await Notification.create({
        eventId,
        eventType,
        channel,
        template,
        recipientUserId,
        recipientEmail: recipientEmail ?? null,
        subject: subject.slice(0, 200),
        referenceId: referenceId ?? null,
        traceId: traceId ?? null,
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
    return this.findByEvent(eventId, channel);
  }

  /**
   * Klaim hak mengirim: PENDING/FAILED, atau SENDING yang klaimnya sudah
   * kedaluwarsa, menjadi SENDING. Satu UPDATE bersyarat -- dari beberapa
   * konsumen yang mencoba bersamaan, tepat satu yang mendapat true.
   */
  async claim(notificationsId, leaseSeconds) {
    // leaseSeconds dari konfigurasi server; Number() memastikan hanya angka
    // yang masuk ke ekspresi SQL.
    const lease = Number(leaseSeconds);
    if (!Number.isFinite(lease)) throw new Error(`leaseSeconds tidak valid: ${leaseSeconds}`);

    const [affected] = await Notification.update(
      {
        status: 'SENDING',
        lockedUntil: Sequelize.literal(`SYSTIMESTAMP + NUMTODSINTERVAL(${lease}, 'SECOND')`),
        updatedAt: now(),
      },
      {
        where: {
          notificationsId,
          [Op.or]: [
            { status: { [Op.in]: ['PENDING', 'FAILED'] } },
            { status: 'SENDING', lockedUntil: { [Op.lt]: now() } },
          ],
        },
      }
    );
    return affected === 1;
  }

  /** note: catatan untuk push yang sebagian perangkatnya gagal; null bila semua beres. */
  async markSent(notificationsId, note = null) {
    await Notification.update(
      {
        status: 'SENT',
        attempts: plusAttempt(),
        sentAt: now(),
        lockedUntil: null,
        lastError: note ? String(note).slice(0, 500) : null,
        updatedAt: now(),
      },
      { where: { notificationsId } }
    );
  }

  /** Percobaan gagal; kembali PENDING supaya retry berikutnya bisa mengklaim lagi. */
  async recordAttemptError(notificationsId, message) {
    await Notification.update(
      {
        status: 'PENDING',
        lockedUntil: null,
        attempts: plusAttempt(),
        lastError: String(message ?? '').slice(0, 500),
        updatedAt: now(),
      },
      { where: { notificationsId } }
    );
  }

  /**
   * Semua percobaan habis. Event-nya ada di DLQ untuk diperiksa/diputar ulang.
   * Berlaku untuk saluran event ini yang masih berjalan (PENDING/SENDING).
   * Baris yang sudah SENT atau FAILED tidak disentuh, dan alasan gagal milik
   * baris itu sendiri (mis. error SMTP) tidak ditimpa error saluran lain.
   */
  async markFailed(eventId, message) {
    const where = { eventId, status: { [Op.in]: ['PENDING', 'SENDING'] } };
    await Notification.update(
      { status: 'FAILED', lockedUntil: null, lastError: String(message ?? '').slice(0, 500), updatedAt: now() },
      { where: { ...where, lastError: null } }
    );
    await Notification.update({ status: 'FAILED', lockedUntil: null, updatedAt: now() }, { where });
  }

  /**
   * Gagal permanen untuk satu baris, tanpa menunggu retry habis (mis. semua
   * token push sudah mati: mencoba lagi tidak akan berhasil).
   */
  async markFailedById(notificationsId, message) {
    await Notification.update(
      {
        status: 'FAILED',
        attempts: plusAttempt(),
        lockedUntil: null,
        lastError: String(message ?? '').slice(0, 500),
        updatedAt: now(),
      },
      { where: { notificationsId } }
    );
  }
}

export { CHANNELS };
export default NotificationRepository;
