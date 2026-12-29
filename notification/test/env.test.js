import './helpers/env.js';

import test from 'node:test';
import assert from 'node:assert/strict';

const { default: env, createEnv } = await import('../src/config/env.js');

const required = {
  DB_USER: 'u',
  DB_PASSWORD: 'p',
  DB_CONNECT_STRING: 'db:1521/X',
  RABBITMQ_URL: 'amqp://localhost',
};

/** createEnv dengan sumber buatan; undefined = variabel tidak ada. */
async function loadEnv(overrides = {}) {
  const source = { ...required, ...overrides };
  for (const key of Object.keys(source)) if (source[key] === undefined) delete source[key];
  return createEnv(source);
}

test('export default dibaca dari process.env (helper test)', () => {
  assert.equal(env.database.user, 'test_user');
  assert.equal(env.push.provider, 'log');
});

test('default: provider log, nilai bawaan, objek dibekukan', async () => {
  const env = await loadEnv({
    NODE_ENV: '', HEALTH_PORT: '', HEALTH_HOST: '', RABBITMQ_EXCHANGE: '', RABBITMQ_PREFETCH: '',
    NOTIFICATION_MAX_ATTEMPTS: '', NOTIFICATION_RETRY_DELAY_MS: '', DB_POOL_MIN: '', DB_POOL_MAX: '',
    EMAIL_PROVIDER: '', PUSH_PROVIDER: '', EMAIL_FROM: '', FCM_ANNOUNCEMENT_TOPIC: '', APP_BASE_URL: '', LOG_LEVEL: '',
  });
  assert.equal(env.nodeEnv, 'development');
  assert.equal(env.isProduction, false);
  assert.deepEqual({ ...env.health }, { port: 3002, host: '127.0.0.1' });
  assert.equal(env.database.poolMin, 1);
  assert.equal(env.database.poolMax, 4);
  assert.equal(env.rabbitmq.exchange, 'bhap.events');
  assert.equal(env.rabbitmq.prefetch, 10);
  assert.equal(env.rabbitmq.maxAttempts, 5);
  assert.equal(env.rabbitmq.retryDelayMs, 30_000);
  assert.equal(env.email.provider, 'log');
  assert.equal(env.email.from, 'BHAP KPR <no-reply@bhap.local>');
  assert.equal(env.email.smtp, null);
  assert.equal(env.push.provider, 'log');
  assert.equal(env.push.serviceAccountFile, null);
  assert.equal(env.push.announcementTopic, 'announcements');
  assert.equal(env.appBaseUrl, 'http://localhost:5173');
  assert.equal(env.log.level, 'debug');
  assert.equal(env.log.loki, null);
  assert.ok(Object.isFrozen(env));
  assert.ok(Object.isFrozen(env.rabbitmq));
});

test('produksi: level log info', async () => {
  const env = await loadEnv({ NODE_ENV: 'production', LOG_LEVEL: '' });
  assert.equal(env.isProduction, true);
  assert.equal(env.nodeEnv, 'production');
  assert.equal(env.log.level, 'info');
});

test('nilai diisi: angka dibaca, garis miring di akhir APP_BASE_URL dibuang', async () => {
  const env = await loadEnv({
    HEALTH_PORT: '4000', HEALTH_HOST: '0.0.0.0', RABBITMQ_PREFETCH: '3', NOTIFICATION_MAX_ATTEMPTS: '2',
    APP_BASE_URL: 'https://app.bhap.test///', LOG_LEVEL: 'warn', EMAIL_FROM: 'Bank <x@y.z>',
  });
  assert.equal(env.health.port, 4000);
  assert.equal(env.health.host, '0.0.0.0');
  assert.equal(env.rabbitmq.prefetch, 3);
  assert.equal(env.rabbitmq.maxAttempts, 2);
  assert.equal(env.appBaseUrl, 'https://app.bhap.test');
  assert.equal(env.log.level, 'warn');
  assert.equal(env.email.from, 'Bank <x@y.z>');
});

test('SMTP: host wajib; port default 587; secure dan login opsional', async () => {
  let env = await loadEnv({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'mailpit', SMTP_PORT: '', SMTP_SECURE: '', SMTP_USER: '', SMTP_PASSWORD: '' });
  assert.deepEqual({ ...env.email.smtp }, { host: 'mailpit', port: 587, secure: false, user: null, password: null });

  env = await loadEnv({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'smtp.test', SMTP_PORT: '465', SMTP_SECURE: 'true', SMTP_USER: 'u', SMTP_PASSWORD: 'p' });
  assert.deepEqual({ ...env.email.smtp }, { host: 'smtp.test', port: 465, secure: true, user: 'u', password: 'p' });

  await assert.rejects(loadEnv({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: '' }), /Konfigurasi SMTP_HOST belum diisi/);
});

test('FCM: file service account wajib; topik bisa diganti', async () => {
  const env = await loadEnv({ PUSH_PROVIDER: 'fcm', FIREBASE_SERVICE_ACCOUNT_FILE: 'secrets/sa.json', FCM_ANNOUNCEMENT_TOPIC: 'promo' });
  assert.equal(env.push.provider, 'fcm');
  assert.equal(env.push.serviceAccountFile, 'secrets/sa.json');
  assert.equal(env.push.announcementTopic, 'promo');
  await assert.rejects(loadEnv({ PUSH_PROVIDER: 'fcm', FIREBASE_SERVICE_ACCOUNT_FILE: undefined }), /FIREBASE_SERVICE_ACCOUNT_FILE/);
});

test('Loki: aktif bila LOKI_HOST diisi, username dan password wajib', async () => {
  const env = await loadEnv({ LOKI_HOST: 'https://loki.test', LOKI_USERNAME: 'id', LOKI_PASSWORD: 'tok' });
  assert.deepEqual({ ...env.log.loki }, { host: 'https://loki.test', username: 'id', password: 'tok' });
  await assert.rejects(loadEnv({ LOKI_HOST: 'https://loki.test', LOKI_USERNAME: '' }), /LOKI_USERNAME/);
});

test('validasi: wajib, angka, dan pilihan yang tidak sah ditolak dengan pesan jelas', async () => {
  await assert.rejects(loadEnv({ DB_USER: '' }), /Konfigurasi DB_USER belum diisi/);
  await assert.rejects(loadEnv({ RABBITMQ_URL: undefined }), /RABBITMQ_URL/);
  await assert.rejects(loadEnv({ HEALTH_PORT: 'abc' }), /HEALTH_PORT harus berupa angka, bukan "abc"/);
  await assert.rejects(loadEnv({ EMAIL_PROVIDER: 'ses' }), /EMAIL_PROVIDER harus salah satu dari \[smtp, log\], bukan "ses"/);
  await assert.rejects(loadEnv({ LOG_LEVEL: 'verbose' }), /LOG_LEVEL/);
});
