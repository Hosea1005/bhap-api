import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import OutboxRelayService from '../../src/services/outboxRelayService.js';

afterEach(() => mock.timers.reset());

const flush = async () => { for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

function relay(results) {
  const queue = [...results];
  const svc = new OutboxRelayService({
    outbox: {}, unitOfWork: {}, publisher: {}, intervalMs: 2000, batchSize: 2, errorBackoffMs: 30_000,
  });
  svc.relayOnce = mock.fn(async () => {
    const next = queue.shift();
    if (typeof next === 'function') return next();
    if (next instanceof Error) throw next;
    return next ?? 0;
  });
  return svc;
}

test('loop relay: batch penuh langsung lanjut, batch sebagian menunggu interval, error memakai backoff', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const svc = relay([2, 1, new Error('ORA-00942'), 0]);
  svc.start();
  svc.start(); // dobel start diabaikan

  mock.timers.tick(1999);
  assert.equal(svc.relayOnce.mock.callCount(), 0);
  mock.timers.tick(1);
  await flush();
  assert.equal(svc.relayOnce.mock.callCount(), 1);

  mock.timers.tick(0); // batch penuh -> jalan lagi tanpa jeda
  await flush();
  assert.equal(svc.relayOnce.mock.callCount(), 2);

  mock.timers.tick(2000); // batch sebagian -> interval normal
  await flush();
  assert.equal(svc.relayOnce.mock.callCount(), 3);

  mock.timers.tick(29_999); // error -> backoff
  await flush();
  assert.equal(svc.relayOnce.mock.callCount(), 3);
  mock.timers.tick(1);
  await flush();
  assert.equal(svc.relayOnce.mock.callCount(), 4);

  await svc.stop();
  mock.timers.tick(60_000);
  await flush();
  assert.equal(svc.relayOnce.mock.callCount(), 4, 'setelah stop tidak ada tick lagi');
});

test('stop menunggu batch yang sedang berjalan selesai', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  let release;
  const svc = relay([() => new Promise((resolve) => { release = resolve; })]);
  svc.start();
  mock.timers.tick(2000);
  await flush();
  assert.equal(svc.relayOnce.mock.callCount(), 1);

  let stopped = false;
  const stopping = svc.stop().then(() => { stopped = true; });
  mock.timers.tick(50);
  await flush();
  assert.equal(stopped, false, 'masih menunggu batch');

  release(0);
  await flush();
  mock.timers.tick(50);
  await stopping;
  assert.equal(stopped, true);
});
