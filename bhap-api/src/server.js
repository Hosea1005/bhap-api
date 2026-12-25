import env from './config/env.js';
import { initDatabase, closeDatabase } from './database/connection.js';
import { buildContainer } from './container.js';
import { createApp } from './app.js';
import logger from './utils/logger.js';

/**
 * Titik masuk aplikasi.
 *
 * Urutannya penting: koneksi database (Sequelize) disiapkan SEBELUM server
 * mendengarkan. Kalau dibalik,
 * request pertama yang datang sebelum pool siap akan gagal dengan error yang
 * menyesatkan -- terlihat seperti query yang salah, padahal koneksinya yang
 * belum ada.
 */
async function main() {
  await initDatabase(env.database);
  logger.info({ connectString: env.database.connectString }, 'database (sequelize) siap');

  const container = await buildContainer();

  // Folder penyimpanan dibuat saat start, bukan saat unggahan pertama. Kalau
  // menunggu unggahan, kegagalan izin tulis baru ketahuan di tengah demo.
  await container.integrations.fileStorage.init();

  const app = createApp(container);

  const server = app.listen(env.http.port, env.http.host, () => {
    logger.info(
      { url: `http://${env.http.host}:${env.http.port}/api/v1` },
      'server listening'
    );
    logCorsOrigins();
    if (env.http.host === '0.0.0.0') {
      logger.info(
        'host 0.0.0.0: bisa diakses dari HP di jaringan yang sama lewat IP lokal'
      );
    }
  });

  await startBackground(container.background);
  setupGracefulShutdown(server, container.background);
}

function logCorsOrigins() {
  const origins = env.http.corsOrigins;
  logger.info({ corsOrigins: origins }, 'origin CORS yang diizinkan');
  const localOnly = origins.every((origin) =>
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  );
  if (env.isProduction && localOnly) {
    logger.warn(
      { corsOrigins: origins },
      'CORS_ORIGINS hanya berisi localhost: web yang dibuka dari domain/IP server akan kena CORS error. ' +
        'Isi WEB_ORIGINS di .env root (Docker) atau CORS_ORIGINS; abaikan bila web memang di localhost.'
    );
  }
}

/** Relay outbox -> RabbitMQ. Tidak pernah membuat bhap-api gagal start. */
async function startBackground({ eventPublisher, outboxRelay }) {
  if (!eventPublisher) {
    logger.warn(
      'RABBITMQ_URL kosong: event notifikasi dicatat di gry_outbox_events tapi belum dikirim'
    );
    return;
  }
  await eventPublisher.start();
  outboxRelay.start();
}

/**
 * Menutup server dan pool dengan rapi saat proses dihentikan.
 *
 * Tanpa ini, Ctrl+C memutus koneksi di tengah transaksi dan Oracle baru
 * melepas sesinya setelah timeout. Saat development itu berarti pool penuh
 * oleh sesi mati setelah beberapa kali restart.
 */
function setupGracefulShutdown(server, { eventPublisher, outboxRelay }) {
  let shuttingDown = false;

  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutdown dimulai');

    server.close(async () => {
      try {
        // Relay dihentikan sebelum pool ditutup: putaran yang sedang berjalan
        // butuh koneksi untuk commit.
        await outboxRelay?.stop();
        await eventPublisher?.close();
        await closeDatabase();
        logger.info('shutdown selesai');
        process.exit(0);
      } catch (error) {
        logger.error({ err: error }, 'shutdown gagal menutup pool');
        process.exit(1);
      }
    });

    // Jaring pengaman: kalau ada koneksi yang tidak mau tutup, proses tetap
    // berhenti setelah 10 detik alih-alih menggantung selamanya.
    setTimeout(() => {
      logger.error('shutdown dipaksa berhenti setelah 10 detik');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  logger.fatal({ err: error }, 'aplikasi gagal start');
  process.exit(1);
});
