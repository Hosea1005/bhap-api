import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

import amqplib from 'amqplib';
import { createClient } from '@supabase/supabase-js';

import FileStorage from '../../src/integrations/storage/FileStorage.js';
import LocalFileStorage from '../../src/integrations/storage/LocalFileStorage.js';
import SupabaseFileStorage from '../../src/integrations/storage/SupabaseFileStorage.js';
import EventPublisher from '../../src/integrations/messaging/EventPublisher.js';
import RabbitMqEventPublisher from '../../src/integrations/messaging/RabbitMqEventPublisher.js';
import { NotFoundError } from '../../src/errors/index.js';
import logger from '../../src/utils/logger.js';

afterEach(() => mock.restoreAll());

async function readAll(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

test('kelas dasar storage dan publisher melempar "belum diimplementasikan"', async () => {
  const storage = new FileStorage();
  await assert.rejects(storage.save(Buffer.from('')), /FileStorage\.save/);
  await assert.rejects(storage.readStream('x'), /readStream/);
  await assert.rejects(storage.remove('x'), /remove/);
  const publisher = new EventPublisher();
  await assert.rejects(publisher.publish({}), /EventPublisher\.publish/);
  assert.throws(() => publisher.isConnected(), /isConnected/);
  await assert.rejects(publisher.close(), /close/);
});

// ---- LocalFileStorage ---------------------------------------------------------------

test('storage lokal: simpan, baca, hapus; prefix dibersihkan', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bhap-storage-'));
  try {
    const storage = new LocalFileStorage({ directory: path.join(dir, 'uploads') });
    const saved = await storage.save(Buffer.from('isi berkas'), { prefix: '../app-12/ktp', extension: '.jpg' });
    assert.match(saved.storageKey, /^app-12ktp-\d+-[0-9a-f]{16}\.jpg$/);
    assert.equal(saved.size, 10);
    assert.equal(await readAll(await storage.readStream(saved.storageKey)), 'isi berkas');

    await storage.remove(saved.storageKey);
    await storage.remove(saved.storageKey); // sudah tidak ada: diam saja
    await assert.rejects(storage.readStream(saved.storageKey), (e) => e instanceof NotFoundError && /tidak ditemukan di penyimpanan/.test(e.message));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('storage lokal: path traversal ditolak; error hapus selain ENOENT diteruskan', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bhap-storage-'));
  try {
    const storage = new LocalFileStorage({ directory: dir });
    await storage.init();
    await assert.rejects(storage.readStream('../../etc/passwd'), /Berkas tidak ditemukan\./);
    await assert.rejects(storage.remove('../luar.txt'), NotFoundError);

    await fs.mkdir(path.join(dir, 'folder'));
    await assert.rejects(storage.remove('folder'), (e) => e.code && e.code !== 'ENOENT');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

// ---- SupabaseFileStorage ------------------------------------------------------------

/** Prototipe StorageFileApi (tidak diekspor storage-js) diambil dari instance. */
const fileApiProto = Object.getPrototypeOf(createClient('http://localhost:1', 'kunci-palsu').storage.from('b'));

function supabase() {
  return new SupabaseFileStorage({ url: 'http://localhost:1', serviceRoleKey: 'kunci-palsu', bucket: 'dokumen' });
}

test('supabase: unggah tanpa upsert, nama berkas aman dan unik', async () => {
  const upload = mock.method(fileApiProto, 'upload', async () => ({ data: {}, error: null }));
  const storage = supabase();
  await storage.init();
  const saved = await storage.save(Buffer.from('abc'), { prefix: 'app/12', extension: '.pdf' });
  assert.match(saved.storageKey, /^app12-\d+-[0-9a-f]{16}\.pdf$/);
  assert.equal(saved.size, 3);
  const [key, body, options] = upload.mock.calls[0].arguments;
  assert.equal(key, saved.storageKey);
  assert.equal(body.toString(), 'abc');
  assert.deepEqual(options, { contentType: 'application/octet-stream', upsert: false });

  mock.restoreAll();
  mock.method(fileApiProto, 'upload', async () => ({ data: null, error: { message: 'bucket penuh' } }));
  await assert.rejects(storage.save(Buffer.from('abc'), { prefix: 'a', extension: '.pdf' }), /Gagal mengunggah berkas ke Supabase Storage: bucket penuh/);
});

test('supabase: unduh jadi stream Node; tidak ada / error -> NotFound', async () => {
  mock.method(fileApiProto, 'download', async () => ({ data: new Blob(['isi supabase']), error: null }));
  assert.equal(await readAll(await supabase().readStream('k')), 'isi supabase');

  mock.restoreAll();
  mock.method(fileApiProto, 'download', async () => ({ data: null, error: { message: 'Object not found' } }));
  await assert.rejects(supabase().readStream('k'), NotFoundError);
  mock.restoreAll();
  mock.method(fileApiProto, 'download', async () => ({ data: null, error: null }));
  await assert.rejects(supabase().readStream('k'), NotFoundError);
});

test('supabase: hapus berkas; error diteruskan', async () => {
  const remove = mock.method(fileApiProto, 'remove', async () => ({ data: [], error: null }));
  await supabase().remove('k');
  assert.deepEqual(remove.mock.calls[0].arguments[0], ['k']);
  mock.restoreAll();
  mock.method(fileApiProto, 'remove', async () => ({ data: null, error: { message: 'izin ditolak' } }));
  await assert.rejects(supabase().remove('k'), /Gagal menghapus berkas di Supabase Storage: izin ditolak/);
});

// ---- RabbitMqEventPublisher ---------------------------------------------------------

class FakeChannel extends EventEmitter {
  published = [];
  exchanges = [];
  async assertExchange(...args) { this.exchanges.push(args); }
  publish(...args) { this.published.push(args); return true; }
  async waitForConfirms() {}
}

function connectFake() {
  const connection = new EventEmitter();
  connection.close = mock.fn(async () => {});
  const connect = mock.method(amqplib, 'connect', async () => connection);
  return { connection, connect };
}

function quietLogger() {
  return { warn: mock.method(logger, 'warn', () => {}), info: mock.method(logger, 'info', () => {}), error: mock.method(logger, 'error', () => {}) };
}

test('rabbitmq: belum terhubung -> publish ditolak; close tanpa koneksi aman', async () => {
  const publisher = new RabbitMqEventPublisher({ url: 'amqp://x', exchange: 'bhap.events' });
  assert.equal(publisher.isConnected(), false);
  await assert.rejects(publisher.publish({ eventId: 'e', eventType: 't', occurredAt: new Date().toISOString(), data: {} }), /RabbitMQ belum terhubung/);
  await publisher.close();
});

test('rabbitmq: setup channel konfirmasi, publish persisten dengan trace header', async () => {
  const log = quietLogger();
  const { connection, connect } = connectFake();
  const publisher = new RabbitMqEventPublisher({ url: 'amqp://rabbit', exchange: 'bhap.events' });
  await publisher.start();

  const [url, options] = connect.mock.calls[0].arguments;
  assert.equal(url, 'amqp://rabbit');
  assert.equal(options.clientProperties.connection_name, 'bhap-api outbox-relay');
  assert.equal(options.recovery.maxRetries, Infinity);

  const channel = new FakeChannel();
  await options.recovery.setup({ createConfirmChannel: async () => channel });
  assert.deepEqual(channel.exchanges[0], ['bhap.events', 'topic', { durable: true }]);
  assert.equal(publisher.isConnected(), true);

  const occurredAt = '2026-12-29T00:00:10.000Z';
  await publisher.publish({ eventId: 'e1', eventType: 'application.status_changed', occurredAt, traceId: 'trace-1', data: { a: 1 } });
  const [exchange, routingKey, body, props] = channel.published[0];
  assert.equal(exchange, 'bhap.events');
  assert.equal(routingKey, 'application.status_changed');
  assert.deepEqual(JSON.parse(body), { eventId: 'e1', eventType: 'application.status_changed', version: 1, source: 'bhap-api', occurredAt, traceId: 'trace-1', data: { a: 1 } });
  assert.equal(props.persistent, true);
  assert.equal(props.messageId, 'e1');
  assert.equal(props.timestamp, Date.parse(occurredAt) / 1000);
  assert.deepEqual(props.headers, { 'x-trace-id': 'trace-1' });

  await publisher.publish({ eventId: 'e2', eventType: 't', occurredAt, data: {} });
  assert.deepEqual(channel.published[1][3].headers, {});

  // Event koneksi hanya dicatat; error channel tidak menjatuhkan proses.
  channel.emit('error', new Error('PRECONDITION_FAILED'));
  connection.emit('connect');
  connection.emit('connect-failed', new Error('ECONNREFUSED'));
  connection.emit('error', new Error('boom'));
  connection.emit('handler-error', new Error('listener'));
  assert.equal(log.info.mock.callCount(), 1);
  assert.equal(log.warn.mock.callCount(), 3);
  assert.equal(log.error.mock.callCount(), 1);

  // Channel lama yang tertutup setelah diganti tidak mengosongkan channel baru.
  const replacement = new FakeChannel();
  await options.recovery.setup({ createConfirmChannel: async () => replacement });
  channel.emit('close');
  assert.equal(publisher.isConnected(), true);
  replacement.emit('close');
  assert.equal(publisher.isConnected(), false);

  await options.recovery.setup({ createConfirmChannel: async () => new FakeChannel() });
  connection.emit('disconnect', undefined);
  assert.equal(publisher.isConnected(), false);
  connection.emit('disconnect', new Error('putus'));
  connection.emit('connect-failed', undefined);
  connection.emit('error', undefined);

  await publisher.close();
  assert.equal(connection.close.mock.callCount(), 1);
  await publisher.close();
  assert.equal(connection.close.mock.callCount(), 1);
});

test('rabbitmq: gagal menutup koneksi hanya dicatat', async () => {
  const log = quietLogger();
  const { connection } = connectFake();
  connection.close = async () => { throw new Error('sudah tertutup'); };
  const publisher = new RabbitMqEventPublisher({ url: 'amqp://x', exchange: 'e' });
  await publisher.start();
  await publisher.close();
  assert.equal(log.warn.mock.calls.at(-1).arguments[1], 'rabbitmq: gagal menutup koneksi');

  const { connection: second } = connectFake();
  second.close = async () => { throw undefined; };
  const other = new RabbitMqEventPublisher({ url: 'amqp://x', exchange: 'e' });
  await other.start();
  await other.close();
});
