import logger from '../utils/logger.js';

/**
 * Mengirim event dari gry_outbox_events ke message broker, lalu menandainya
 * terkirim. Berjalan di latar belakang proses bhap-api (dimulai server.js).
 *
 * Satu putaran = satu transaksi:
 *   1. kunci sampai `batchSize` event yang belum terkirim (SKIP LOCKED);
 *   2. publish satu per satu, urut id, dan tandai published_at;
 *   3. commit.
 * Publish pertama yang gagal menghentikan putaran (urutan event per pengajuan
 * tetap terjaga); event itu dicoba lagi pada putaran berikutnya.
 *
 * Kalau proses mati setelah publish tapi sebelum commit, event terkirim lagi
 * nanti (at-least-once). Konsumen wajib idempoten terhadap eventId.
 */
class OutboxRelayService {
  #timer = null;
  #running = false;
  #stopped = true;

  /**
   * @param {{
   *   outbox: import('../repositories/outboxRepository.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default,
   *   publisher: import('../integrations/messaging/EventPublisher.js').default,
   *   intervalMs?: number,
   *   batchSize?: number,
   *   errorBackoffMs?: number
   * }} deps
   */
  constructor({ outbox, unitOfWork, publisher, intervalMs = 2000, batchSize = 50, errorBackoffMs = 30_000 }) {
    this.outbox = outbox;
    this.unitOfWork = unitOfWork;
    this.publisher = publisher;
    this.intervalMs = intervalMs;
    this.batchSize = batchSize;
    this.errorBackoffMs = errorBackoffMs;
  }

  start() {
    if (!this.#stopped) return;
    this.#stopped = false;
    this.#schedule(this.intervalMs);
    logger.info({ intervalMs: this.intervalMs }, 'outbox relay berjalan');
  }

  /** Menunggu putaran yang sedang berjalan selesai, lalu berhenti. */
  async stop() {
    this.#stopped = true;
    clearTimeout(this.#timer);
    while (this.#running) await new Promise((resolve) => setTimeout(resolve, 50));
  }

  /**
   * Satu putaran. Mengembalikan jumlah event yang terkirim.
   * Tidak menyentuh database selama broker belum terhubung.
   */
  async relayOnce() {
    if (!this.publisher.isConnected()) return 0;

    return this.unitOfWork.run(async (tx) => {
      const pending = await this.outbox.lockPending(this.batchSize, tx);
      let published = 0;

      for (const row of pending) {
        try {
          await this.publisher.publish(toEvent(row));
          await this.outbox.markPublished(row.outboxEventsId, tx);
          published += 1;
        } catch (error) {
          await this.outbox.markFailed(row.outboxEventsId, error.message, tx);
          logger.warn(
            { err: error.message, eventId: row.eventId, traceId: row.traceId ?? undefined },
            'outbox: publish gagal, dicoba lagi nanti'
          );
          break;
        }
      }

      if (published > 0) logger.debug({ published }, 'outbox: event terkirim');
      return published;
    });
  }

  #schedule(delay) {
    if (this.#stopped) return;
    this.#timer = setTimeout(() => this.#tick(), delay);
    // Timer ini tidak boleh menahan proses tetap hidup saat shutdown.
    this.#timer.unref?.();
  }

  async #tick() {
    this.#running = true;
    let next = this.intervalMs;
    try {
      const published = await this.relayOnce();
      // Batch penuh: kemungkinan masih ada antrean, langsung lanjut.
      if (published === this.batchSize) next = 0;
    } catch (error) {
      // Mis. tabel outbox belum dibuat (sql/11-outbox.sql) atau database mati.
      logger.error({ err: error }, 'outbox relay gagal (sql/11-outbox.sql sudah dijalankan?)');
      next = this.errorBackoffMs;
    } finally {
      this.#running = false;
    }
    this.#schedule(next);
  }
}

/** Baris outbox -> event yang dikirim ke broker. */
function toEvent(row) {
  return {
    eventId: row.eventId,
    eventType: row.eventType,
    occurredAt: new Date(row.createdAt).toISOString(),
    traceId: row.traceId ?? null,
    data: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
  };
}

export { toEvent };
export default OutboxRelayService;
