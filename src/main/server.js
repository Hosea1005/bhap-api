'use strict';

const env = require('./config/env');
const { createPool, closePool } = require('../infrastructure/database/oracle/connection');
const { buildContainer } = require('./container');
const { createApp } = require('./app');

/**
 * Titik masuk aplikasi.
 *
 * Urutannya penting: pool dibuat SEBELUM server mendengarkan. Kalau dibalik,
 * request pertama yang datang sebelum pool siap akan gagal dengan error yang
 * menyesatkan -- terlihat seperti query yang salah, padahal koneksinya yang
 * belum ada.
 */
async function main() {
  await createPool(env.database);
  console.log(`[db] pool siap -> ${env.database.connectString}`);

  const container = buildContainer();

  // Folder penyimpanan dibuat saat start, bukan saat unggahan pertama. Kalau
  // menunggu unggahan, kegagalan izin tulis baru ketahuan di tengah demo.
  await container.services.fileStorage.init();

  const app = createApp(container);

  const server = app.listen(env.http.port, env.http.host, () => {
    console.log(`[http] http://${env.http.host}:${env.http.port}/api/v1`);
    console.log(`[http] health: http://${env.http.host}:${env.http.port}/api/v1/health`);
    if (env.http.host === '0.0.0.0') {
      console.log('[http] host 0.0.0.0: bisa diakses dari HP di jaringan yang sama lewat IP lokal');
    }
  });

  setupGracefulShutdown(server);
}

/**
 * Menutup server dan pool dengan rapi saat proses dihentikan.
 *
 * Tanpa ini, Ctrl+C memutus koneksi di tengah transaksi dan Oracle baru
 * melepas sesinya setelah timeout. Saat development itu berarti pool penuh
 * oleh sesi mati setelah beberapa kali restart.
 */
function setupGracefulShutdown(server) {
  let shuttingDown = false;

  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[shutdown] ${signal} diterima, menutup...`);

    server.close(async () => {
      try {
        await closePool();
        console.log('[shutdown] selesai');
        process.exit(0);
      } catch (error) {
        console.error('[shutdown] gagal menutup pool:', error);
        process.exit(1);
      }
    });

    // Jaring pengaman: kalau ada koneksi yang tidak mau tutup, proses tetap
    // berhenti setelah 10 detik alih-alih menggantung selamanya.
    setTimeout(() => {
      console.error('[shutdown] dipaksa berhenti setelah 10 detik');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[fatal] aplikasi gagal start:', error);
  process.exit(1);
});
