import { parseEvent } from './applicationEvent.js';
import {
  renderApplicationStatusEmail,
  renderApplicationStatusPush,
  renderWelcomeEmail,
  renderAnnouncementPush,
} from './templates.js';
import { CHANNELS } from '../repositories/notificationRepository.js';
import { maskToken } from '../push/PushSender.js';

/** "budi@example.com" -> "b***@example.com". */
function maskEmail(email) {
  const at = String(email ?? '').indexOf('@');
  return at > 0 ? `${email[0]}***${email.slice(at)}` : '***';
}

/**
 * Lama klaim pengiriman. Harus lebih lama dari satu pengiriman SMTP paling
 * lambat (timeout socket 20 detik) dan lebih pendek dari total jeda retry
 * (default 4 x 30 detik), supaya klaim pemegang yang mati sempat kedaluwarsa
 * sebelum percobaan terakhir.
 */
const CLAIM_LEASE_SECONDS = 60;

/** Salinan lain dari event yang sama sedang mengirim; coba lagi nanti. */
class NotificationInProgressError extends Error {
  constructor(eventId) {
    super(`Notifikasi event ${eventId} sedang dikirim proses lain`);
    this.name = 'NotificationInProgressError';
  }
}

/**
 * Logika notifikasi, terlepas dari RabbitMQ (konsumen ada di messaging/).
 *
 * Satu event dikirim ke setiap saluran yang berlaku: EMAIL, dan PUSH bila
 * event membawa perangkat (data.devices). Tiap saluran punya baris sendiri
 * di gry_notifications (UNIQUE event_id + channel), jadi saluran yang sudah
 * terkirim tidak dikirim ulang saat saluran lain dicoba lagi.
 *
 * handle() aman dipanggil berkali-kali untuk event yang sama. Hasilnya:
 *   SENT      minimal satu saluran terkirim sekarang
 *   DUPLICATE semua saluran sudah pernah terkirim, dilewati
 *   FAILED    push ditolak permanen (semua token mati); tidak dicoba lagi
 *   SKIPPED   transisi ini memang tidak dikirimi notifikasi
 * Melempar  -> konsumen mencoba lagi (atau DLQ untuk InvalidEventError).
 *              Saluran yang sudah SENT tetap SENT.
 *
 * Dua salinan event yang sama yang diproses BERSAMAAN dijaga oleh klaim
 * (repository.claim): hanya satu yang mengirim.
 */
class NotificationService {
  /**
   * @param {{
   *   notifications: import('../repositories/notificationRepository.js').default,
   *   emailSender: import('../email/EmailSender.js').default,
   *   pushSender?: import('../push/PushSender.js').default,
   *   announcementTopic?: string,
   *   appBaseUrl: string,
   *   logger: import('pino').Logger
   * }} deps
   */
  constructor({ notifications, emailSender, pushSender, announcementTopic = 'announcements', appBaseUrl, logger }) {
    this.notifications = notifications;
    this.emailSender = emailSender;
    this.pushSender = pushSender ?? null;
    this.announcementTopic = announcementTopic;
    this.appBaseUrl = appBaseUrl;
    this.logger = logger;
  }

  /**
   * Isi email/push dan penerima per jenis event. user.registered tanpa push:
   * saat registrasi belum ada HP yang terdaftar.
   * @returns {{ email: object|null, push: object|null, devices: object[],
   *             recipient: { appUsersId: number, email: string },
   *             referenceId: string|null, context: object }}
   */
  #compose(event) {
    const { data } = event;
    if (event.eventType === 'user.registered') {
      return {
        email: renderWelcomeEmail(data, { appBaseUrl: this.appBaseUrl, occurredAt: event.occurredAt }),
        push: null,
        devices: [],
        recipient: { appUsersId: data.appUsersId, email: data.email },
        referenceId: null,
        context: { appUsersId: data.appUsersId },
      };
    }
    return {
      email: renderApplicationStatusEmail(data, { appBaseUrl: this.appBaseUrl }),
      push: renderApplicationStatusPush(data),
      devices: data.devices,
      recipient: data.applicant,
      referenceId: data.applicationNumber,
      context: { applicationsId: data.applicationsId, appUsersId: data.applicant.appUsersId, toStatus: data.toStatus },
    };
  }

  async handle(raw) {
    const event = parseEvent(raw);
    if (event.eventType === 'announcement.published') return this.#broadcast(event);
    const composed = this.#compose(event);
    const { email, push, devices, recipient, context } = composed;
    const log = this.logger.child({
      eventId: event.eventId,
      traceId: event.traceId ?? undefined,
      eventType: event.eventType,
      ...context,
    });

    const deliveries = [];
    if (email) {
      deliveries.push({
        channel: CHANNELS.EMAIL,
        template: email.template,
        subject: email.subject,
        // Riwayat hanya butuh petunjuk penerima, bukan alamat utuh: email
        // nasabah disimpan ter-mask (b***@example.com). Pengiriman (juga saat
        // retry) memakai alamat dari event, bukan dari kolom ini.
        recipientEmail: maskEmail(recipient.email),
        send: (record) => this.#sendEmail(record, recipient, email, log),
      });
    }
    if (push && devices.length > 0 && this.pushSender) {
      deliveries.push({
        channel: CHANNELS.PUSH,
        template: push.template,
        subject: push.title,
        recipientEmail: null,
        // Push yang sudah FAILED tidak dikirim ulang saat event dicoba lagi
        // karena saluran lain (mis. email) gagal: token mati tetap mati, dan
        // push yang terlambat tidak berguna. Email FAILED tetap boleh
        // dicoba lagi (mis. event dari DLQ diputar ulang).
        retryFailed: false,
        send: (record) => this.#sendPush(record, devices, push, log),
      });
    }

    if (deliveries.length === 0) {
      log.debug('notifikasi dilewati: transisi tanpa email maupun push');
      return 'SKIPPED';
    }

    // Semua saluran dicoba walau yang pertama gagal; error pertama diteruskan
    // supaya event dicoba lagi (saluran yang sudah SENT dilewati saat itu).
    const outcomes = [];
    let firstError = null;
    for (const delivery of deliveries) {
      try {
        outcomes.push(await this.#deliver(delivery, event, composed, log));
      } catch (error) {
        firstError ??= error;
      }
    }
    if (firstError) throw firstError;
    if (outcomes.includes('SENT')) return 'SENT';
    return outcomes.includes('FAILED') ? 'FAILED' : 'DUPLICATE';
  }

  /** Satu saluran: catat PENDING, klaim, kirim. */
  async #deliver({ channel, template, subject, recipientEmail, retryFailed = true, send }, event, { recipient, referenceId }, log) {
    let record = await this.notifications.findByEvent(event.eventId, channel);
    if (record?.status === 'SENT') {
      log.info({ channel }, 'notifikasi dilewati: event ini sudah pernah terkirim');
      return 'DUPLICATE';
    }
    if (record?.status === 'FAILED' && !retryFailed) {
      log.info({ channel }, 'notifikasi dilewati: saluran ini sudah gagal permanen');
      return 'FAILED';
    }

    record ??= await this.notifications.createPending({
      eventId: event.eventId,
      eventType: event.eventType,
      channel,
      template,
      recipientUserId: recipient.appUsersId,
      recipientEmail,
      subject,
      referenceId,
      traceId: event.traceId,
    });
    // Konsumen lain baru saja mengirimnya.
    if (record.status === 'SENT') return 'DUPLICATE';

    // Hanya pemegang klaim yang mengirim. Yang kalah tidak membuang event:
    // ia dicoba lagi lewat queue retry, dan saat itu biasanya sudah SENT.
    if (!(await this.notifications.claim(record.notificationsId, CLAIM_LEASE_SECONDS))) {
      const latest = await this.notifications.findByEvent(event.eventId, channel);
      if (latest?.status === 'SENT') return 'DUPLICATE';
      throw new NotificationInProgressError(event.eventId);
    }

    return send(record);
  }

  async #sendEmail(record, recipient, email, log) {
    try {
      await this.emailSender.send({
        to: recipient.email,
        subject: email.subject,
        text: email.text,
        html: email.html,
      });
    } catch (error) {
      await this.notifications.recordAttemptError(record.notificationsId, error.message);
      throw error;
    }

    await this.notifications.markSent(record.notificationsId);
    log.info({ template: email.template }, 'email notifikasi terkirim');
    return 'SENT';
  }

  /**
   * Push ke semua HP pemohon. Aturannya:
   *   - minimal satu HP menerima        -> SENT (HP yang gagal dicatat di last_error)
   *   - tidak ada yang menerima, ada gangguan sementara -> dicoba lagi
   *   - semua token mati/salah          -> FAILED, tidak dicoba lagi
   * Push yang sudah sampai ke sebagian HP tidak diulang, supaya HP itu tidak
   * menerima notifikasi dua kali.
   */
  async #sendPush(record, devices, push, log) {
    let result;
    try {
      result = await this.pushSender.send(devices, { title: push.title, body: push.body, data: push.data });
    } catch (error) {
      await this.notifications.recordAttemptError(record.notificationsId, error.message);
      throw error;
    }

    const summary = describePushResult(result);
    const problems = result.invalid.length + result.failed.length > 0;
    if (result.invalid.length > 0) {
      log.warn(
        { invalidTokens: result.invalid.map((t) => `${maskToken(t.pushToken)} ${t.reason}`) },
        'push: token tidak berlaku lagi (aplikasi dihapus atau token salah)'
      );
    }

    if (result.sent > 0) {
      await this.notifications.markSent(record.notificationsId, problems ? summary : null);
      log.info({ template: push.template, devices: devices.length, sent: result.sent }, 'push notifikasi terkirim');
      return 'SENT';
    }
    if (result.failed.length > 0) {
      await this.notifications.recordAttemptError(record.notificationsId, summary);
      throw new Error(`push gagal dikirim: ${summary}`);
    }
    await this.notifications.markFailedById(record.notificationsId, summary);
    log.warn({ template: push.template }, 'push tidak dikirim: semua token perangkat tidak berlaku');
    return 'FAILED';
  }

  /**
   * Pengumuman: satu push ke topik FCM, bukan per nasabah, jadi tidak dicatat
   * di gry_notifications (tabel itu per penerima). Gagal dilempar supaya
   * dicoba lagi. Pengiriman ganda hanya mungkin bila push terkirim tetapi ack
   * ke RabbitMQ gagal; isinya sama, jadi dampaknya kecil.
   */
  async #broadcast(event) {
    const log = this.logger.child({
      eventId: event.eventId,
      traceId: event.traceId ?? undefined,
      eventType: event.eventType,
      announcementId: event.data.announcementId,
    });
    if (!this.pushSender) {
      log.debug('push pengumuman dilewati: pengirim push tidak ada');
      return 'SKIPPED';
    }
    const push = renderAnnouncementPush(event.data);
    await this.pushSender.sendToTopic(this.announcementTopic, { title: push.title, body: push.body, data: push.data });
    log.info({ topic: this.announcementTopic }, 'push pengumuman terkirim ke topik');
    return 'SENT';
  }

  /** Dipanggil konsumen saat semua percobaan habis. Tidak pernah melempar. */
  async giveUp(raw, error) {
    const eventId = raw?.eventId;
    if (!eventId) return;
    try {
      await this.notifications.markFailed(eventId, error?.message);
    } catch (markError) {
      this.logger.error({ err: markError, eventId }, 'gagal menandai notifikasi FAILED');
    }
  }
}

/** "1 terkirim; 1 token mati (…abc123 UNREGISTERED: ...)" untuk kolom last_error. */
function describePushResult({ sent, invalid, failed }) {
  const parts = [`${sent} terkirim`];
  const list = (items) => items.map((t) => `${maskToken(t.pushToken)} ${t.reason}`).join(', ');
  if (invalid.length > 0) parts.push(`${invalid.length} token mati (${list(invalid)})`);
  if (failed.length > 0) parts.push(`${failed.length} gagal (${list(failed)})`);
  return parts.join('; ');
}

export { NotificationInProgressError, CLAIM_LEASE_SECONDS, maskEmail };
export default NotificationService;
