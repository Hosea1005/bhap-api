import amqplib from 'amqplib';

import EventPublisher from './EventPublisher.js';
import logger from '../../utils/logger.js';

/**
 * Publish event ke exchange topic RabbitMQ, routing key = eventType
 * (mis. application.status_changed). Siapa yang mendengar ditentukan oleh
 * binding di sisi konsumen (notification-service), bukan di sini.
 *
 * - Koneksi memakai recovery bawaan amqplib: putus -> sambung ulang sendiri
 *   dengan backoff. bhap-api tidak pernah gagal start atau crash karena
 *   RabbitMQ mati; event cukup menunggu di outbox.
 * - Confirm channel: publish() menunggu ack broker, jadi "terkirim" berarti
 *   benar-benar sudah disimpan RabbitMQ (pesan persistent, exchange durable).
 */
class RabbitMqEventPublisher extends EventPublisher {
  #url;
  #exchange;
  #connection = null;
  #channel = null;

  /** @param {{ url: string, exchange: string }} config */
  constructor({ url, exchange }) {
    super();
    this.#url = url;
    this.#exchange = exchange;
  }

  /** Mulai menyambung di latar belakang; tidak menunggu RabbitMQ siap. */
  async start() {
    this.#connection = await amqplib.connect(this.#url, {
      clientProperties: { connection_name: 'bhap-api outbox-relay' },
      recovery: {
        waitForConnect: false,
        initialDelay: 1000,
        maxDelay: 30_000,
        maxRetries: Infinity,
        setup: async (model) => {
          const channel = await model.createConfirmChannel();
          channel.on('error', (err) => logger.warn({ err }, 'rabbitmq: channel publisher error'));
          channel.on('close', () => {
            if (this.#channel === channel) this.#channel = null;
          });
          await channel.assertExchange(this.#exchange, 'topic', { durable: true });
          this.#channel = channel;
        },
      },
    });

    this.#connection.on('connect', () => logger.info({ exchange: this.#exchange }, 'rabbitmq: publisher terhubung'));
    this.#connection.on('disconnect', (err) => {
      this.#channel = null;
      logger.warn({ err: err?.message }, 'rabbitmq: publisher terputus, menyambung ulang');
    });
    this.#connection.on('connect-failed', (err) =>
      logger.warn({ err: err?.message }, 'rabbitmq: gagal terhubung, dicoba lagi')
    );
    // Wajib ada: tanpa listener 'error', proses mati walau recovery bisa menyambung ulang.
    this.#connection.on('error', (err) => logger.warn({ err: err?.message }, 'rabbitmq: connection error'));
    this.#connection.on('handler-error', (err) => logger.error({ err }, 'rabbitmq: listener melempar'));
  }

  isConnected() {
    return this.#channel !== null;
  }

  async publish({ eventId, eventType, occurredAt, traceId, data }) {
    const channel = this.#channel;
    if (!channel) throw new Error('RabbitMQ belum terhubung');

    const body = Buffer.from(
      JSON.stringify({ eventId, eventType, version: 1, source: 'bhap-api', occurredAt, traceId, data })
    );
    channel.publish(this.#exchange, eventType, body, {
      persistent: true,
      contentType: 'application/json',
      messageId: eventId,
      type: eventType,
      timestamp: Math.floor(Date.parse(occurredAt) / 1000),
      appId: 'bhap-api',
      headers: traceId ? { 'x-trace-id': traceId } : {},
    });
    // Resolve setelah broker mengonfirmasi SEMUA pesan di channel ini.
    await channel.waitForConfirms();
  }

  async close() {
    if (!this.#connection) return;
    try {
      await this.#connection.close();
    } catch (error) {
      logger.warn({ err: error?.message }, 'rabbitmq: gagal menutup koneksi');
    }
    this.#connection = null;
    this.#channel = null;
  }
}

export default RabbitMqEventPublisher;
