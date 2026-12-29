import fs from 'node:fs';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

import env from './config/env.js';
import logger from './utils/logger.js';
import { initDatabase, closeDatabase, ping } from './database/connection.js';
import NotificationRepository from './repositories/notificationRepository.js';
import SmtpEmailSender from './email/SmtpEmailSender.js';
import LogEmailSender from './email/LogEmailSender.js';
import FcmPushSender from './push/FcmPushSender.js';
import LogPushSender from './push/LogPushSender.js';
import NotificationService from './notifications/notificationService.js';
import NotificationConsumer from './messaging/consumer.js';

/**
 * notification-service: mendengarkan event bhap-api di RabbitMQ dan
 * mengirim email serta push notification ke pemohon. Tidak punya API publik -- hanya /health untuk
 * pemantauan (tidak lewat gateway).
 */
async function main(config = env) {
  await initDatabase(config.database);
  logger.info({ connectString: config.database.connectString }, 'database (sequelize) siap');

  const emailSender =
    config.email.provider === 'smtp'
      ? new SmtpEmailSender(config.email.smtp, config.email.from)
      : new LogEmailSender(logger);
  logger.info({ provider: config.email.provider }, 'pengirim email siap');

  const pushSender =
    config.push.provider === 'fcm' ? new FcmPushSender(readServiceAccount(config.push.serviceAccountFile)) : new LogPushSender(logger);
  logger.info({ provider: config.push.provider }, 'pengirim push siap');

  const service = new NotificationService({
    notifications: new NotificationRepository(),
    emailSender,
    pushSender,
    announcementTopic: config.push.announcementTopic,
    appBaseUrl: config.appBaseUrl,
    logger,
  });

  const consumer = new NotificationConsumer({ config: config.rabbitmq, service, logger });
  await consumer.start();

  const health = startHealthServer(consumer, config.health);
  setupGracefulShutdown({ consumer, emailSender, health });
  return { consumer, health, emailSender, pushSender };
}

/**
 * Membaca service account Firebase. Pesan error sengaja tidak memuat isi
 * file (ada kunci privat di dalamnya).
 */
function readServiceAccount(file) {
  let json;
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`FIREBASE_SERVICE_ACCOUNT_FILE tidak bisa dibaca sebagai JSON (${file}): ${error.code ?? error.name}`);
  }
  if (json.type !== 'service_account') {
    throw new Error(`FIREBASE_SERVICE_ACCOUNT_FILE bukan service account Firebase (${file}).`);
  }
  return json;
}

/** GET /health -> 200 kalau RabbitMQ dan database tersambung, selain itu 503. */
function startHealthServer(consumer, { port, host } = env.health) {
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'GET' || req.url !== '/health') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Tidak ditemukan.' } }));
      return;
    }
    let database = 'up';
    try {
      await ping();
    } catch {
      database = 'down';
    }
    const rabbitmq = consumer.isConnected() ? 'up' : 'down';
    const ok = database === 'up' && rabbitmq === 'up';
    res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: { status: ok ? 'ok' : 'degraded', service: 'notification', database, rabbitmq } }));
  });
  server.listen(port, host, () =>
    logger.info({ url: `http://${host}:${server.address().port}/health` }, 'health endpoint siap')
  );
  return server;
}

function setupGracefulShutdown({ consumer, emailSender, health }) {
  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutdown dimulai');
    setTimeout(() => {
      logger.error('shutdown dipaksa berhenti setelah 10 detik');
      process.exit(1);
    }, 10_000).unref();
    try {
      // Konsumen dulu: pesan yang belum di-ack kembali ke queue dan diproses
      // lagi setelah service jalan (penjaga eventId mencegah email ganda).
      await consumer.close();
      health.close();
      await emailSender.close();
      await closeDatabase();
      logger.info('shutdown selesai');
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'shutdown gagal');
      process.exit(1);
    }
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

function start() {
  return main().catch((error) => {
    logger.fatal({ err: error }, 'notification-service gagal start');
    process.exit(1);
  });
}

// Hanya berjalan saat dipanggil langsung (node src/server.js), tidak saat
// di-import oleh test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();

export { main, start, readServiceAccount, startHealthServer, setupGracefulShutdown };
