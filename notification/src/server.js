import fs from 'node:fs';
import http from 'node:http';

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
async function main() {
  await initDatabase(env.database);
  logger.info({ connectString: env.database.connectString }, 'database (sequelize) siap');

  const emailSender =
    env.email.provider === 'smtp'
      ? new SmtpEmailSender(env.email.smtp, env.email.from)
      : new LogEmailSender(logger);
  logger.info({ provider: env.email.provider }, 'pengirim email siap');

  const pushSender =
    env.push.provider === 'fcm' ? new FcmPushSender(readServiceAccount(env.push.serviceAccountFile)) : new LogPushSender(logger);
  logger.info({ provider: env.push.provider }, 'pengirim push siap');

  const service = new NotificationService({
    notifications: new NotificationRepository(),
    emailSender,
    pushSender,
    announcementTopic: env.push.announcementTopic,
    appBaseUrl: env.appBaseUrl,
    logger,
  });

  const consumer = new NotificationConsumer({ config: env.rabbitmq, service, logger });
  await consumer.start();

  const health = startHealthServer(consumer);
  setupGracefulShutdown({ consumer, emailSender, health });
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
function startHealthServer(consumer) {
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
  server.listen(env.health.port, env.health.host, () =>
    logger.info({ url: `http://${env.health.host}:${env.health.port}/health` }, 'health endpoint siap')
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

main().catch((error) => {
  logger.fatal({ err: error }, 'notification-service gagal start');
  process.exit(1);
});
