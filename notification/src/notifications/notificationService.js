import { parseEvent } from './applicationEvent.js';
import { renderApplicationStatusEmail, renderWelcomeEmail } from './templates.js';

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
 * handle() aman dipanggil berkali-kali untuk event yang sama: baris
 * gry_notifications per eventId adalah penjaganya. Hasilnya:
 *   SENT      email terkirim sekarang
 *   DUPLICATE event ini sudah pernah terkirim, dilewati
 *   SKIPPED   transisi ini memang tidak dikirimi email
 * Melempar  -> konsumen mencoba lagi (atau DLQ untuk InvalidEventError).
 *
 * Dua salinan event yang sama yang diproses BERSAMAAN dijaga oleh klaim
 * (repository.claim): hanya satu yang mengirim.
 */
class NotificationService {
  /**
   * @param {{
   *   notifications: import('../repositories/notificationRepository.js').default,
   *   emailSender: import('../email/EmailSender.js').default,
   *   appBaseUrl: string,
   *   logger: import('pino').Logger
   * }} deps
   */
  constructor({ notifications, emailSender, appBaseUrl, logger }) {
    this.notifications = notifications;
    this.emailSender = emailSender;
    this.appBaseUrl = appBaseUrl;
    this.logger = logger;
  }

  /**
   * Isi email dan penerima per jenis event.
   * @returns {{ email: object|null, recipient: { appUsersId: number, email: string },
   *             referenceId: string|null, context: object }}
   */
  #compose(event) {
    const { data } = event;
    if (event.eventType === 'user.registered') {
      return {
        email: renderWelcomeEmail(data, { appBaseUrl: this.appBaseUrl, occurredAt: event.occurredAt }),
        recipient: { appUsersId: data.appUsersId, email: data.email },
        referenceId: null,
        context: { appUsersId: data.appUsersId },
      };
    }
    return {
      email: renderApplicationStatusEmail(data, { appBaseUrl: this.appBaseUrl }),
      recipient: data.applicant,
      referenceId: data.applicationNumber,
      context: { applicationsId: data.applicationsId, appUsersId: data.applicant.appUsersId, toStatus: data.toStatus },
    };
  }

  async handle(raw) {
    const event = parseEvent(raw);
    const { email, recipient, referenceId, context } = this.#compose(event);
    const log = this.logger.child({
      eventId: event.eventId,
      traceId: event.traceId ?? undefined,
      eventType: event.eventType,
      ...context,
    });

    if (!email) {
      log.debug('notifikasi dilewati: transisi tanpa email');
      return 'SKIPPED';
    }

    let record = await this.notifications.findByEvent(event.eventId);
    if (record?.status === 'SENT') {
      log.info('notifikasi dilewati: event ini sudah pernah terkirim');
      return 'DUPLICATE';
    }

    record ??= await this.notifications.createPending({
      eventId: event.eventId,
      eventType: event.eventType,
      template: email.template,
      recipientUserId: recipient.appUsersId,
      recipientEmail: recipient.email,
      subject: email.subject,
      referenceId,
      traceId: event.traceId,
    });
    // Konsumen lain baru saja mengirimnya.
    if (record.status === 'SENT') return 'DUPLICATE';

    // Hanya pemegang klaim yang mengirim. Yang kalah tidak membuang event:
    // ia dicoba lagi lewat queue retry, dan saat itu biasanya sudah SENT.
    if (!(await this.notifications.claim(record.notificationsId, CLAIM_LEASE_SECONDS))) {
      const latest = await this.notifications.findByEvent(event.eventId);
      if (latest?.status === 'SENT') return 'DUPLICATE';
      throw new NotificationInProgressError(event.eventId);
    }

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

export { NotificationInProgressError, CLAIM_LEASE_SECONDS };
export default NotificationService;
