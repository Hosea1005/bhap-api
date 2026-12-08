import { abstractMethod } from '../../utils/abstractMethod.js';

/**
 * Pengirim event ke message broker. Relay outbox hanya mengenal kontrak ini,
 * tidak tahu RabbitMQ.
 *
 * publish() baru boleh resolve setelah broker MENERIMA event (publisher
 * confirm). Kalau belum terhubung atau ditolak, ia melempar -- event tetap di
 * outbox dan dicoba lagi pada putaran berikutnya.
 */
class EventPublisher {
  /**
   * @param {{ eventId: string, eventType: string, occurredAt: string,
   *           traceId: string|null, data: object }} event
   */
  async publish(event) { abstractMethod('EventPublisher', 'publish'); }
  isConnected() { abstractMethod('EventPublisher', 'isConnected'); }
  async close() { abstractMethod('EventPublisher', 'close'); }
}

export default EventPublisher;
