import test from 'node:test';
import assert from 'node:assert/strict';

import OutboxRelayService, { toEvent } from '../../src/services/outboxRelayService.js';

const row = (id, extra = {}) => ({
  outboxEventsId: id,
  eventId: `evt-${id}`,
  eventType: 'application.status_changed',
  payload: JSON.stringify({ applicationsId: id, toStatus: 'SUBMITTED' }),
  traceId: 'trace-1',
  createdAt: new Date('2026-12-07T01:02:03Z'),
  ...extra,
});

function relay({ rows = [], connected = true, publish } = {}) {
  const marks = [];
  const published = [];
  const service = new OutboxRelayService({
    outbox: {
      lockPending: async () => rows,
      markPublished: async (id) => marks.push(`ok:${id}`),
      markFailed: async (id, message) => marks.push(`fail:${id}:${message}`),
    },
    unitOfWork: { run: (work) => work({ connection: {} }) },
    publisher: {
      isConnected: () => connected,
      publish: publish ?? (async (event) => published.push(event)),
    },
  });
  return { service, marks, published };
}

test('relay mengirim event urut id dan menandainya terkirim', async () => {
  const { service, marks, published } = relay({ rows: [row(1), row(2)] });
  assert.equal(await service.relayOnce(), 2);
  assert.deepEqual(marks, ['ok:1', 'ok:2']);
  assert.deepEqual(published.map((e) => e.eventId), ['evt-1', 'evt-2']);
});

test('publish gagal menghentikan putaran supaya urutan tetap terjaga', async () => {
  let calls = 0;
  const { service, marks } = relay({
    rows: [row(1), row(2), row(3)],
    publish: async () => {
      calls += 1;
      if (calls === 2) throw new Error('nack');
    },
  });
  assert.equal(await service.relayOnce(), 1);
  assert.deepEqual(marks, ['ok:1', 'fail:2:nack']);
});

test('relay tidak menyentuh database selama broker belum terhubung', async () => {
  const { service, marks } = relay({ rows: [row(1)], connected: false });
  assert.equal(await service.relayOnce(), 0);
  assert.deepEqual(marks, []);
});

test('baris outbox menjadi event dengan payload JSON dan waktu ISO', () => {
  assert.deepEqual(toEvent(row(7)), {
    eventId: 'evt-7',
    eventType: 'application.status_changed',
    occurredAt: '2026-12-07T01:02:03.000Z',
    traceId: 'trace-1',
    data: { applicationsId: 7, toStatus: 'SUBMITTED' },
  });
});

test('toEvent: payload objek dipakai apa adanya; tanpa traceId -> null; gagal publish tanpa traceId', async () => {
  const event = toEvent(row(5, { payload: { a: 1 }, traceId: undefined }));
  assert.deepEqual(event.data, { a: 1 });
  assert.equal(event.traceId, null);

  const { service, marks } = relay({ rows: [row(6, { traceId: null })], publish: async () => { throw new Error('nack'); } });
  assert.equal(await service.relayOnce(), 0);
  assert.deepEqual(marks, ['fail:6:nack']);
});
