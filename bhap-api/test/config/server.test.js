import test, { beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import { Sequelize } from 'sequelize';

import env from '../../src/config/env.js';
import { main, start, logCorsOrigins, startBackground, setupGracefulShutdown } from '../../src/server.js';
import { round2 } from '../../src/services/shared/round2.js';
import '../../src/routes/types.js';
import logger from '../../src/utils/logger.js';

let signalListeners;
beforeEach(() => {
  signalListeners = { SIGINT: process.listeners('SIGINT'), SIGTERM: process.listeners('SIGTERM') };
});
afterEach(() => {
  // Lepas handler sinyal yang dipasang test supaya tidak bocor ke test berikutnya.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    for (const listener of process.listeners(signal)) {
      if (!signalListeners[signal].includes(listener)) process.removeListener(signal, listener);
    }
  }
  mock.restoreAll();
  mock.timers.reset();
});

const quiet = () => ({
  info: mock.method(logger, 'info', () => {}),
  warn: mock.method(logger, 'warn', () => {}),
  error: mock.method(logger, 'error', () => {}),
  fatal: mock.method(logger, 'fatal', () => {}),
});
const flush = async () => { for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

test('round2 membulatkan dua desimal', () => {
  assert.equal(round2(2.346), 2.35);
  assert.equal(round2(1.2), 1.2);
  assert.equal(round2(-1.234), -1.23);
});

test('peringatan CORS hanya di produksi bila semua origin localhost', () => {
  const log = quiet();
  logCorsOrigins({ ...env, isProduction: true, http: { ...env.http, corsOrigins: ['http://localhost:5173', 'http://127.0.0.1:3000'] } });
  assert.equal(log.warn.mock.callCount(), 1);
  logCorsOrigins({ ...env, isProduction: true, http: { ...env.http, corsOrigins: ['https://app.contoh.id'] } });
  logCorsOrigins({ ...env, isProduction: false, http: { ...env.http, corsOrigins: ['http://localhost:5173'] } });
  logCorsOrigins();
  assert.equal(log.warn.mock.callCount(), 1);
  assert.equal(log.info.mock.callCount(), 4);
});

test('background: tanpa RabbitMQ hanya peringatan; dengan RabbitMQ publisher & relay dinyalakan', async () => {
  const log = quiet();
  await startBackground({ eventPublisher: null, outboxRelay: null });
  assert.match(log.warn.mock.calls[0].arguments[0], /RABBITMQ_URL kosong/);
  const eventPublisher = { start: mock.fn(async () => {}) };
  const outboxRelay = { start: mock.fn() };
  await startBackground({ eventPublisher, outboxRelay });
  assert.equal(eventPublisher.start.mock.callCount(), 1);
  assert.equal(outboxRelay.start.mock.callCount(), 1);
});

function fakeServer() {
  const server = new EventEmitter();
  server.close = mock.fn((callback) => { server.closeCallback = callback; });
  return server;
}

test('shutdown rapi: relay dihentikan, publisher & pool ditutup, exit 0; sinyal kedua diabaikan', async () => {
  quiet();
  const exit = mock.method(process, 'exit', () => {});
  const order = [];
  const server = fakeServer();
  setupGracefulShutdown(server, {
    outboxRelay: { stop: async () => order.push('relay') },
    eventPublisher: { close: async () => order.push('publisher') },
  });
  process.emit('SIGTERM');
  process.emit('SIGINT');
  assert.equal(server.close.mock.callCount(), 1);
  await server.closeCallback();
  assert.deepEqual(order, ['relay', 'publisher']);
  assert.deepEqual(exit.mock.calls.map((c) => c.arguments[0]), [0]);
});

test('shutdown: gagal menutup -> exit 1; tanpa background tetap jalan; macet 10 detik -> dipaksa', async () => {
  const log = quiet();
  const exit = mock.method(process, 'exit', () => {});
  const failing = fakeServer();
  setupGracefulShutdown(failing, { outboxRelay: { stop: async () => { throw new Error('relay macet'); } }, eventPublisher: null });
  process.emit('SIGINT');
  await failing.closeCallback();
  assert.deepEqual(exit.mock.calls.map((c) => c.arguments[0]), [1]);
  assert.equal(log.error.mock.calls[0].arguments[1], 'shutdown gagal menutup pool');

  mock.timers.enable({ apis: ['setTimeout'] });
  const stuck = fakeServer();
  setupGracefulShutdown(stuck, {});
  process.emit('SIGTERM');
  mock.timers.tick(10_000);
  assert.deepEqual(exit.mock.calls.map((c) => c.arguments[0]), [1, 1]);
  assert.equal(log.error.mock.calls.at(-1).arguments[0], 'shutdown dipaksa berhenti setelah 10 detik');
  mock.timers.reset();
  await stuck.closeCallback();
  assert.equal(exit.mock.calls.at(-1).arguments[0], 0);
});

test('main: DB disiapkan sebelum listen, storage di-init, server mendengarkan', async () => {
  const log = quiet();
  mock.method(Sequelize.prototype, 'authenticate', async () => {});
  const { server, container } = await main({ ...env, http: { ...env.http, port: 0, host: '0.0.0.0' } });
  try {
    await new Promise((resolve) => (server.listening ? resolve() : server.once('listening', resolve)));
    await flush();
    assert.ok(server.address().port > 0);
    assert.ok(container.services.healthService);
    assert.ok(log.info.mock.calls.some((c) => c.arguments[1] === 'database (sequelize) siap'));
    assert.ok(log.info.mock.calls.some((c) => c.arguments[0] === 'host 0.0.0.0: bisa diakses dari HP di jaringan yang sama lewat IP lokal'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  const local = await main({ ...env, http: { ...env.http, port: 0, host: '127.0.0.1' } });
  await new Promise((resolve) => (local.server.listening ? resolve() : local.server.once('listening', resolve)));
  await new Promise((resolve) => local.server.close(resolve));
});

test('start: gagal start dicatat fatal lalu exit 1', async () => {
  const log = quiet();
  const exit = mock.method(process, 'exit', () => {});
  mock.method(Sequelize.prototype, 'authenticate', async () => { throw new Error('ORA-12541: no listener'); });
  // initDatabase sudah terisi dari test main di atas -> paksa gagal di tahap berikutnya.
  const { closeDatabase } = await import('../../src/database/connection.js');
  mock.method(Sequelize.prototype, 'close', async () => {});
  await closeDatabase();
  await start();
  assert.equal(log.fatal.mock.calls[0].arguments[1], 'aplikasi gagal start');
  assert.deepEqual(exit.mock.calls.map((c) => c.arguments[0]), [1]);
});
