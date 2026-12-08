import amqplib from 'amqplib';

import { assertTopology } from './topology.js';
import { InvalidEventError } from '../notifications/applicationEvent.js';

const ATTEMPT_HEADER = 'x-attempt';

/**
 * Memutuskan nasib satu pesan setelah diproses. Dipisah dari amqplib supaya
 * bisa diuji tanpa broker.
 *
 * @returns {'ack' | 'retry' | 'dead-letter'}
 */
function decide(error, attempt, maxAttempts) {
  if (!error) return 'ack';
  // Pesan rusak tidak akan pernah berhasil, mencoba ulang hanya membuang waktu.
  if (error instanceof InvalidEventError || error instanceof SyntaxError) return 'dead-letter';
  return attempt + 1 < maxAttempts ? 'retry' : 'dead-letter';
}

/**
 * Konsumen RabbitMQ dengan reconnect otomatis (recovery amqplib).
 *
 * Satu pesan:
 *   - berhasil                -> ack
 *   - gagal, jatah masih ada  -> salin ke queue retry dengan x-attempt+1, lalu ack
 *   - gagal permanen          -> nack tanpa requeue -> DLX -> DLQ
 * Salinan ke queue retry memakai confirm channel dan ditunggu konfirmasinya
 * sebelum pesan asli di-ack, jadi pesan tidak hilang di antara keduanya.
 */
class NotificationConsumer {
  #connection = null;
  #channel = null;

  /**
   * @param {{
   *   config: { url: string, exchange: string, prefetch: number, maxAttempts: number, retryDelayMs: number },
   *   service: import('../notifications/notificationService.js').default,
   *   logger: import('pino').Logger
   * }} deps
   */
  constructor({ config, service, logger }) {
    this.config = config;
    this.service = service;
    this.logger = logger;
  }

  isConnected() {
    return this.#channel !== null;
  }

  async start() {
    const { url } = this.config;
    this.#connection = await amqplib.connect(url, {
      clientProperties: { connection_name: 'bhap-notification consumer' },
      recovery: {
        waitForConnect: false,
        initialDelay: 1000,
        maxDelay: 30_000,
        maxRetries: Infinity,
        setup: (model) => this.#setup(model),
      },
    });

    const log = this.logger;
    this.#connection.on('connect', () => log.info('rabbitmq: konsumen terhubung'));
    this.#connection.on('disconnect', (err) => {
      this.#channel = null;
      log.warn({ err: err?.message }, 'rabbitmq: konsumen terputus, menyambung ulang');
    });
    this.#connection.on('connect-failed', (err) => log.warn({ err: err?.message }, 'rabbitmq: gagal terhubung, dicoba lagi'));
    this.#connection.on('error', (err) => log.warn({ err: err?.message }, 'rabbitmq: connection error'));
    this.#connection.on('handler-error', (err) => log.error({ err }, 'rabbitmq: listener melempar'));
  }

  async #setup(model) {
    const channel = await model.createConfirmChannel();
    channel.on('error', (err) => this.logger.warn({ err: err?.message }, 'rabbitmq: channel error'));
    channel.on('close', () => {
      if (this.#channel === channel) this.#channel = null;
    });

    const n = await assertTopology(channel, this.config);
    this.names = n;
    await channel.prefetch(this.config.prefetch);
    await channel.consume(n.queue, (msg) => this.#onMessage(channel, msg), { noAck: false });

    this.#channel = channel;
    this.logger.info({ queue: n.queue, exchange: this.config.exchange }, 'rabbitmq: mendengarkan event');
  }

  async #onMessage(channel, msg) {
    // null = konsumen dibatalkan broker (mis. queue dihapus).
    if (!msg) return;

    const attempt = Number(msg.properties.headers?.[ATTEMPT_HEADER] ?? 0);
    let raw = null;
    let error = null;

    try {
      raw = JSON.parse(msg.content.toString('utf8'));
      await this.service.handle(raw);
    } catch (caught) {
      error = caught;
    }

    const action = decide(error, attempt, this.config.maxAttempts);
    const context = {
      eventId: raw?.eventId ?? msg.properties.messageId,
      traceId: raw?.traceId ?? msg.properties.headers?.['x-trace-id'],
      attempt: attempt + 1,
    };

    try {
      if (action === 'ack') {
        channel.ack(msg);
      } else if (action === 'retry') {
        this.logger.warn({ ...context, err: error.message }, 'notifikasi gagal, dicoba lagi');
        channel.sendToQueue(this.names.retryQueue, msg.content, {
          ...msg.properties,
          headers: { ...msg.properties.headers, [ATTEMPT_HEADER]: attempt + 1 },
        });
        await channel.waitForConfirms();
        channel.ack(msg);
      } else {
        this.logger.error({ ...context, err: error.message }, 'notifikasi gagal permanen, dipindah ke DLQ');
        await this.service.giveUp(raw, error);
        channel.nack(msg, false, false);
      }
    } catch (ackError) {
      // Channel putus di tengah: pesan yang belum di-ack dikirim ulang broker
      // setelah reconnect. Penjaga eventId mencegah email ganda.
      this.logger.warn({ ...context, err: ackError?.message }, 'rabbitmq: gagal ack/retry, pesan akan dikirim ulang');
    }
  }

  async close() {
    if (!this.#connection) return;
    try {
      await this.#connection.close();
    } catch (error) {
      this.logger.warn({ err: error?.message }, 'rabbitmq: gagal menutup koneksi');
    }
    this.#connection = null;
    this.#channel = null;
  }
}

export { decide, ATTEMPT_HEADER };
export default NotificationConsumer;
