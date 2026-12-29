import test from 'node:test';
import assert from 'node:assert/strict';

import { assertTopology, names, ROUTING_KEYS } from '../src/messaging/topology.js';

function fakeChannel() {
  const calls = [];
  const record = (kind) => async (...args) => calls.push([kind, ...args]);
  return {
    calls,
    assertExchange: record('exchange'),
    assertQueue: record('queue'),
    bindQueue: record('bind'),
  };
}

test('topologi: exchange topic, DLX fanout, queue utama, retry, dan DLQ', async () => {
  const channel = fakeChannel();
  const n = await assertTopology(channel, { exchange: 'bhap.events', retryDelayMs: 30_000 });

  assert.deepEqual(n, names());
  assert.deepEqual(channel.calls.filter(([k]) => k === 'exchange'), [
    ['exchange', 'bhap.events', 'topic', { durable: true }],
    ['exchange', 'notification.dlx', 'fanout', { durable: true }],
  ]);

  const queue = (name) => channel.calls.find(([k, q]) => k === 'queue' && q === name)?.[2];
  assert.deepEqual(queue(n.queue), { durable: true, deadLetterExchange: 'notification.dlx' });
  assert.deepEqual(queue(n.deadLetterQueue), { durable: true });
  // Retry: pesan menunggu TTL lalu kembali ke queue utama lewat default exchange.
  assert.deepEqual(queue(n.retryQueue), {
    durable: true,
    messageTtl: 30_000,
    deadLetterExchange: '',
    deadLetterRoutingKey: n.queue,
  });
});

test('topologi: queue utama terikat ke setiap routing key, DLQ ke DLX', async () => {
  const channel = fakeChannel();
  const n = await assertTopology(channel, { exchange: 'bhap.events', retryDelayMs: 1000 });
  const binds = channel.calls.filter(([k]) => k === 'bind');

  assert.deepEqual(binds[0], ['bind', n.deadLetterQueue, n.deadLetterExchange, '']);
  assert.deepEqual(
    binds.slice(1).map(([, queue, exchange, key]) => [queue, exchange, key]),
    ROUTING_KEYS.map((key) => [n.queue, 'bhap.events', key])
  );
  assert.deepEqual(ROUTING_KEYS, ['application.status_changed', 'user.registered', 'announcement.published']);
});
