import test, { mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import amqplib from 'amqplib';

import NotificationConsumer, { ATTEMPT_HEADER } from '../src/messaging/consumer.js';
import { InvalidEventError } from '../src/notifications/applicationEvent.js';

afterEach(() => mock.restoreAll());

function recordingLogger() {
  const entries = [];
  const log = (level) => (obj, msg) =>
    entries.push(typeof obj === 'string' ? { level, obj: {}, msg: obj } : { level, obj, msg });
  return { entries, info: log('info'), warn: log('warn'), error: log('error') };
}

class FakeChannel extends EventEmitter {
  acks = [];
  nacks = [];
  sent = [];
  onMessage = null;
  failAck = false;
  async assertExchange() {}
  async assertQueue() {}
  async bindQueue() {}
  async prefetch(count) {
    this.prefetchCount = count;
  }
  async consume(queue, handler, options) {
    this.consumed = { queue, options };
    this.onMessage = handler;
  }
  ack(msg) {
    if (this.failAck) throw new Error('channel closed');
    this.acks.push(msg);
  }
  nack(msg, allUpTo, requeue) {
    this.nacks.push({ msg, allUpTo, requeue });
  }
  sendToQueue(queue, content, options) {
    this.sent.push({ queue, content, options });
  }
  async waitForConfirms() {}
}

class FakeConnection extends EventEmitter {
  closed = false;
  failClose = false;
  async close() {
    if (this.failClose) throw new Error('already closed');
    this.closed = true;
  }
}

const config = { url: 'amqp://test', exchange: 'bhap.events', prefetch: 7, maxAttempts: 3, retryDelayMs: 1000 };

async function startConsumer({ handle = async () => 'SENT', giveUp = async () => {} } = {}) {
  const connection = new FakeConnection();
  const channel = new FakeChannel();
  let connectArgs;
  mock.method(amqplib, 'connect', async (...args) => {
    connectArgs = args;
    return connection;
  });

  const handled = [];
  const gaveUp = [];
  const service = {
    handle: async (raw) => (handled.push(raw), handle(raw)),
    giveUp: async (raw, error) => (gaveUp.push({ raw, error }), giveUp(raw, error)),
  };
  const logger = recordingLogger();
  const consumer = new NotificationConsumer({ config, service, logger });
  await consumer.start();
  // amqplib memanggil setup ini setiap kali (ulang) terhubung.
  await connectArgs[1].recovery.setup({ createConfirmChannel: async () => channel });
  return { consumer, connection, channel, connectArgs, handled, gaveUp, logger };
}

const message = (body, { attempt, messageId = 'msg-1', traceId } = {}) => ({
  content: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
  properties: {
    messageId,
    headers: {
      ...(attempt === undefined ? {} : { [ATTEMPT_HEADER]: attempt }),
      ...(traceId ? { 'x-trace-id': traceId } : {}),
    },
  },
});

const event = { eventId: 'evt-1', traceId: 'trace-1', eventType: 'user.registered' };

test('start: terhubung dengan recovery tanpa batas dan nama koneksi', async () => {
  const { connectArgs, consumer } = await startConsumer();
  const [url, options] = connectArgs;
  assert.equal(url, 'amqp://test');
  assert.equal(options.clientProperties.connection_name, 'bhap-notification consumer');
  assert.equal(options.recovery.maxRetries, Infinity);
  assert.equal(options.recovery.initialDelay, 1000);
  assert.equal(options.recovery.maxDelay, 30_000);
  assert.equal(consumer.isConnected(), true);
});

test('setup: prefetch dari konfigurasi dan consume manual-ack di queue utama', async () => {
  const { channel, consumer } = await startConsumer();
  assert.equal(channel.prefetchCount, 7);
  assert.deepEqual(channel.consumed, { queue: 'notification.application-events', options: { noAck: false } });
  assert.equal(consumer.names.retryQueue, 'notification.application-events.retry');
});

test('pesan sukses: diteruskan ke service sebagai JSON lalu di-ack', async () => {
  const { channel, handled } = await startConsumer();
  const msg = message(event);
  await channel.onMessage(msg);
  assert.deepEqual(handled, [event]);
  assert.deepEqual(channel.acks, [msg]);
  assert.equal(channel.nacks.length, 0);
});

test('msg null (consumer dibatalkan broker): diabaikan', async () => {
  const { channel, handled } = await startConsumer();
  await channel.onMessage(null);
  assert.equal(handled.length, 0);
  assert.equal(channel.acks.length, 0);
});

test('gagal sementara: dikirim ke queue retry dengan x-attempt+1, lalu pesan asli di-ack', async () => {
  const { channel, logger } = await startConsumer({ handle: async () => { throw new Error('SMTP timeout'); } });
  const msg = message(event, { attempt: 1 });
  await channel.onMessage(msg);

  assert.equal(channel.sent.length, 1);
  const [retry] = channel.sent;
  assert.equal(retry.queue, 'notification.application-events.retry');
  assert.equal(retry.content, msg.content);
  assert.equal(retry.options.headers[ATTEMPT_HEADER], 2);
  assert.equal(retry.options.messageId, 'msg-1');
  assert.deepEqual(channel.acks, [msg]);
  const warn = logger.entries.find((e) => e.msg === 'notifikasi gagal, dicoba lagi');
  assert.deepEqual(warn.obj, { eventId: 'evt-1', traceId: 'trace-1', attempt: 2, err: 'SMTP timeout' });
});

test('pesan pertama tanpa header x-attempt dihitung percobaan ke-1', async () => {
  const { channel } = await startConsumer({ handle: async () => { throw new Error('down'); } });
  const msg = message(event);
  msg.properties.headers = undefined;
  await channel.onMessage(msg);
  assert.equal(channel.sent[0].options.headers[ATTEMPT_HEADER], 1);
});

test('jatah percobaan habis: giveUp dipanggil, pesan di-nack tanpa requeue (ke DLQ)', async () => {
  const error = new Error('SMTP masih mati');
  const { channel, gaveUp, logger } = await startConsumer({ handle: async () => { throw error; } });
  const msg = message(event, { attempt: 2 });
  await channel.onMessage(msg);

  assert.equal(channel.sent.length, 0);
  assert.deepEqual(gaveUp, [{ raw: event, error }]);
  assert.deepEqual(channel.nacks, [{ msg, allUpTo: false, requeue: false }]);
  assert.ok(logger.entries.some((e) => e.level === 'error' && e.msg === 'notifikasi gagal permanen, dipindah ke DLQ'));
});

test('JSON rusak: langsung DLQ; eventId dan traceId diambil dari properti pesan', async () => {
  const { channel, handled, gaveUp, logger } = await startConsumer();
  const msg = message('{bukan json', { messageId: 'msg-rusak', traceId: 'trace-header' });
  await channel.onMessage(msg);

  assert.equal(handled.length, 0);
  assert.equal(gaveUp[0].raw, null);
  assert.ok(gaveUp[0].error instanceof SyntaxError);
  assert.equal(channel.nacks.length, 1);
  const entry = logger.entries.find((e) => e.level === 'error');
  assert.equal(entry.obj.eventId, 'msg-rusak');
  assert.equal(entry.obj.traceId, 'trace-header');
});

test('event tidak valid: langsung DLQ walau jatah retry masih ada', async () => {
  const { channel } = await startConsumer({ handle: async () => { throw new InvalidEventError('x'); } });
  await channel.onMessage(message(event, { attempt: 0 }));
  assert.equal(channel.sent.length, 0);
  assert.equal(channel.nacks.length, 1);
});

test('ack gagal (channel putus): tidak melempar, hanya dicatat', async () => {
  const { channel, logger } = await startConsumer();
  channel.failAck = true;
  await assert.doesNotReject(channel.onMessage(message(event)));
  const warn = logger.entries.find((e) => e.msg === 'rabbitmq: gagal ack/retry, pesan akan dikirim ulang');
  assert.equal(warn.obj.err, 'channel closed');
});

test('channel error dicatat; channel ditutup -> isConnected false', async () => {
  const { channel, consumer, logger } = await startConsumer();
  channel.emit('error', new Error('PRECONDITION_FAILED'));
  assert.ok(logger.entries.some((e) => e.msg === 'rabbitmq: channel error' && e.obj.err === 'PRECONDITION_FAILED'));
  channel.emit('close');
  assert.equal(consumer.isConnected(), false);
});

test('close dari channel lama tidak memutus channel baru hasil reconnect', async () => {
  const { channel: oldChannel, consumer, connectArgs } = await startConsumer();
  const newChannel = new FakeChannel();
  await connectArgs[1].recovery.setup({ createConfirmChannel: async () => newChannel });
  oldChannel.emit('close');
  assert.equal(consumer.isConnected(), true);
});

test('event koneksi: connect, disconnect, gagal, error, dan handler-error dicatat', async () => {
  const { connection, consumer, logger } = await startConsumer();
  connection.emit('connect');
  connection.emit('disconnect', new Error('socket hang up'));
  assert.equal(consumer.isConnected(), false);
  connection.emit('disconnect');
  connection.emit('connect-failed', new Error('ECONNREFUSED'));
  connection.emit('connect-failed');
  connection.emit('error', new Error('heartbeat timeout'));
  connection.emit('error');
  connection.emit('handler-error', new Error('listener bug'));

  const messages = logger.entries.map((e) => e.msg);
  for (const expected of [
    'rabbitmq: konsumen terhubung',
    'rabbitmq: konsumen terputus, menyambung ulang',
    'rabbitmq: gagal terhubung, dicoba lagi',
    'rabbitmq: connection error',
    'rabbitmq: listener melempar',
  ]) {
    assert.ok(messages.includes(expected), expected);
  }
  assert.equal(logger.entries.find((e) => e.msg === 'rabbitmq: konsumen terputus, menyambung ulang').obj.err, 'socket hang up');
});

test('close: menutup koneksi sekali; aman dipanggil sebelum start atau dua kali', async () => {
  const idle = new NotificationConsumer({ config, service: {}, logger: recordingLogger() });
  await idle.close();

  const { consumer, connection } = await startConsumer();
  await consumer.close();
  assert.equal(connection.closed, true);
  assert.equal(consumer.isConnected(), false);
  await consumer.close();
});

test('close gagal: dicatat, tidak melempar', async () => {
  const { consumer, connection, logger } = await startConsumer();
  connection.failClose = true;
  await consumer.close();
  assert.ok(logger.entries.some((e) => e.msg === 'rabbitmq: gagal menutup koneksi' && e.obj.err === 'already closed'));
  assert.equal(consumer.isConnected(), false);
});
