import './helpers/env.js';

import test, { mock, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';

import amqplib from 'amqplib';
import nodemailer from 'nodemailer';
import { Sequelize } from 'sequelize';

const { default: env } = await import('../src/config/env.js');
const { main, start, readServiceAccount, startHealthServer, setupGracefulShutdown } = await import('../src/server.js');
const { default: LogEmailSender } = await import('../src/email/LogEmailSender.js');
const { default: SmtpEmailSender } = await import('../src/email/SmtpEmailSender.js');
const { default: LogPushSender } = await import('../src/push/LogPushSender.js');
const { default: FcmPushSender } = await import('../src/push/FcmPushSender.js');
const { closeDatabase } = await import('../src/database/connection.js');
const { default: logger } = await import('../src/utils/logger.js');

// setupGracefulShutdown memasang handler sinyal; lepaskan yang dipasang tiap test.
const SIGNALS = ['SIGINT', 'SIGTERM'];
let before = {};
beforeEach(() => {
  before = Object.fromEntries(SIGNALS.map((s) => [s, process.listeners(s)]));
});
afterEach(() => {
  for (const signal of SIGNALS) {
    for (const listener of process.listeners(signal)) {
      if (!before[signal].includes(listener)) process.removeListener(signal, listener);
    }
  }
  mock.restoreAll();
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bhap-notif-test-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

function writeJson(name, value) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  return file;
}

function serviceAccountFile() {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return writeJson('sa.json', {
    type: 'service_account',
    project_id: 'bhap-test',
    client_email: 'sender@bhap-test.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
}

/** Menangkap process.exit tanpa benar-benar keluar. */
function captureExit() {
  const codes = [];
  let resolve;
  const exited = new Promise((r) => { resolve = r; });
  mock.method(process, 'exit', (code) => {
    codes.push(code);
    resolve(code);
  });
  return { codes, exited };
}

function stubInfra({ authenticate = async () => {} } = {}) {
  mock.method(Sequelize.prototype, 'authenticate', authenticate);
  mock.method(Sequelize.prototype, 'query', async () => [[]]);
  mock.method(Sequelize.prototype, 'close', async () => {});
  const connection = new EventEmitter();
  connection.close = async () => {};
  mock.method(amqplib, 'connect', async () => connection);
}

async function getHealth(server, url = '/health') {
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`);
  return { status: res.status, body: await res.json() };
}

const closeServer = (server) => new Promise((r) => server.close(() => r()));

test('start: main gagal (database tidak bisa dihubungi) -> exit 1', async () => {
  stubInfra({ authenticate: async () => { throw new Error('ORA-12541'); } });
  const fatal = mock.method(logger, 'fatal', () => {});
  const { exited } = captureExit();
  await start();
  assert.equal(await exited, 1);
  assert.equal(fatal.mock.calls[0].arguments[1], 'notification-service gagal start');
});

test('readServiceAccount: file sah dibaca', () => {
  const account = readServiceAccount(serviceAccountFile());
  assert.equal(account.type, 'service_account');
  assert.equal(account.project_id, 'bhap-test');
});

test('readServiceAccount: file tidak ada, bukan JSON, atau bukan service account ditolak', () => {
  assert.throws(() => readServiceAccount(path.join(tmp, 'tidak-ada.json')), /tidak bisa dibaca sebagai JSON .*ENOENT/);
  assert.throws(() => readServiceAccount(writeJson('rusak.json', '{oops')), /tidak bisa dibaca sebagai JSON .*SyntaxError/);
  assert.throws(() => readServiceAccount(writeJson('user.json', { type: 'authorized_user' })), /bukan service account Firebase/);
});

test('health: 404 untuk selain GET /health', async () => {
  const server = startHealthServer({ isConnected: () => true }, { port: 0, host: '127.0.0.1' });
  try {
    const res = await getHealth(server, '/lain');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    const post = await fetch(`http://127.0.0.1:${server.address().port}/health`, { method: 'POST' });
    assert.equal(post.status, 404);
  } finally {
    await closeServer(server);
  }
});

test('health: database belum siap dan RabbitMQ putus -> 503 degraded', async () => {
  await closeDatabase();
  const server = startHealthServer({ isConnected: () => false });
  try {
    const res = await getHealth(server);
    assert.equal(res.status, 503);
    assert.deepEqual(res.body.data, { status: 'degraded', service: 'notification', database: 'down', rabbitmq: 'down' });
  } finally {
    await closeServer(server);
  }
});

test('main (provider log): semua komponen jalan, health 200, SIGTERM -> shutdown rapi exit 0', async () => {
  stubInfra();
  const app = await main();
  assert.ok(app.emailSender instanceof LogEmailSender);
  assert.ok(app.pushSender instanceof LogPushSender);

  // Konsumen dianggap terhubung setelah setup channel dijalankan amqplib.
  const consumer = app.consumer;
  mock.method(consumer, 'isConnected', () => true);
  const res = await getHealth(app.health);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { status: 'ok', service: 'notification', database: 'up', rabbitmq: 'up' });

  const { exited } = captureExit();
  process.emit('SIGTERM');
  assert.equal(await exited, 0);
});

test('main (SMTP + FCM): pengirim sungguhan dipilih dari konfigurasi', async () => {
  stubInfra();
  await closeDatabase();
  mock.method(nodemailer, 'createTransport', () => ({ sendMail: async () => {}, close() {} }));
  const config = {
    ...env,
    email: { provider: 'smtp', from: 'x@y.z', smtp: { host: 'smtp.test', port: 587, secure: false, user: null, password: null } },
    push: { provider: 'fcm', serviceAccountFile: serviceAccountFile(), announcementTopic: 'announcements' },
    health: { port: 0, host: '127.0.0.1' },
  };
  const app = await main(config);
  try {
    assert.ok(app.emailSender instanceof SmtpEmailSender);
    assert.ok(app.pushSender instanceof FcmPushSender);
  } finally {
    await closeServer(app.health);
    await app.consumer.close();
  }
});

function shutdownDeps({ failConsumer = false } = {}) {
  const order = [];
  return {
    order,
    deps: {
      consumer: { close: async () => { order.push('consumer'); if (failConsumer) throw new Error('boom'); } },
      health: { close: () => order.push('health') },
      emailSender: { close: async () => order.push('email') },
    },
  };
}

test('shutdown: konsumen ditutup lebih dulu; sinyal kedua diabaikan', async () => {
  stubInfra();
  const { order, deps } = shutdownDeps();
  const { exited, codes } = captureExit();
  setupGracefulShutdown(deps);
  process.emit('SIGINT');
  process.emit('SIGINT');
  assert.equal(await exited, 0);
  assert.deepEqual(order, ['consumer', 'health', 'email']);
  assert.deepEqual(codes, [0]);
});

test('shutdown gagal -> exit 1', async () => {
  const { deps } = shutdownDeps({ failConsumer: true });
  const { exited } = captureExit();
  setupGracefulShutdown(deps);
  process.emit('SIGTERM');
  assert.equal(await exited, 1);
});

test('shutdown macet lebih dari 10 detik -> dipaksa exit 1', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { codes } = captureExit();
    setupGracefulShutdown({
      consumer: { close: () => new Promise(() => {}) },
      health: { close() {} },
      emailSender: { close: async () => {} },
    });
    process.emit('SIGTERM');
    mock.timers.tick(10_000);
    assert.deepEqual(codes, [1]);
  } finally {
    mock.timers.reset();
  }
});
