import test from 'node:test';
import assert from 'node:assert/strict';

import NotificationService, { maskEmail } from '../src/notifications/notificationService.js';

const event = (overrides = {}, data = {}) => ({
  eventId: '0b8c1d2e-3f4a-4b5c-8d6e-7f8091a2b3c4',
  eventType: 'application.status_changed',
  version: 1,
  occurredAt: '2026-12-29T01:00:00.000Z',
  traceId: null,
  data: {
    applicationsId: 3,
    applicationNumber: 'KPR-2026-000003',
    fromStatus: 'UNDER_REVIEW',
    toStatus: 'APPROVED',
    applicant: { appUsersId: 9, name: 'Citra', email: 'citra@example.com' },
    devices: [{ pushToken: 'token-hp-citra-000001', platform: 'ios' }],
    ...data,
  },
  ...overrides,
});

function recordingLogger() {
  const entries = [];
  const logger = {
    entries,
    child: (bindings) => ({ ...logger, bindings }),
  };
  for (const level of ['debug', 'info', 'warn', 'error']) logger[level] = (obj, msg) => entries.push({ level, obj, msg });
  return logger;
}

function setup({ rows = {}, created = {}, push, email, failMark = false } = {}) {
  const calls = [];
  const logger = recordingLogger();
  const notifications = {
    findByEvent: async (eventId, channel) => rows[channel] ?? null,
    createPending: async (row) => (calls.push(['create', row]), created[row.channel] ?? { notificationsId: row.channel, status: 'PENDING' }),
    claim: async () => true,
    markSent: async (id) => calls.push(['sent', id]),
    recordAttemptError: async (id, msg) => calls.push(['error', id, msg]),
    markFailedById: async (id, msg) => calls.push(['failedById', id, msg]),
    markFailed: async (id, msg) => {
      if (failMark) throw new Error('ORA-03113');
      calls.push(['failed', id, msg]);
    },
  };
  const service = new NotificationService({
    notifications,
    emailSender: { send: email ?? (async () => {}) },
    pushSender: push && { send: push, sendToTopic: async () => {} },
    appBaseUrl: 'http://app.test',
    logger,
  });
  return { service, calls, logger };
}

test('maskEmail: huruf pertama + domain; tanpa "@" atau kosong jadi ***', () => {
  assert.equal(maskEmail('citra@example.com'), 'c***@example.com');
  assert.equal(maskEmail('tanpa-at'), '***');
  assert.equal(maskEmail('@domain.com'), '***');
  assert.equal(maskEmail(undefined), '***');
});

test('traceId null tidak ikut ke log child', async () => {
  const { service, logger } = setup({ push: async () => ({ sent: 1, invalid: [], failed: [] }) });
  let bindings;
  logger.child = (b) => ((bindings = b), logger);
  await service.handle(event({ traceId: null }));
  assert.equal(bindings.traceId, undefined);
  assert.equal(bindings.toStatus, 'APPROVED');
});

test('email sudah SENT dan semua token push mati -> hasil akhir FAILED', async () => {
  const { service, calls } = setup({
    rows: { EMAIL: { notificationsId: 1, status: 'SENT' } },
    push: async (devices) => ({ sent: 0, invalid: devices.map((d) => ({ pushToken: d.pushToken, reason: 'UNREGISTERED' })), failed: [] }),
  });
  assert.equal(await service.handle(event()), 'FAILED');
  assert.equal(calls.find(([k]) => k === 'failedById')[1], 'PUSH');
});

test('baris yang baru dibuat ternyata sudah SENT (konsumen lain menang) -> DUPLICATE', async () => {
  const { service, calls } = setup({ created: { EMAIL: { notificationsId: 1, status: 'SENT' } } });
  assert.equal(await service.handle(event({}, { devices: [] })), 'DUPLICATE');
  assert.equal(calls.some(([k]) => k === 'sent'), false);
});

test('pengirim push melempar (mis. bug jaringan) -> percobaan dicatat dan error diteruskan', async () => {
  const { service, calls } = setup({ push: async () => { throw new Error('socket hang up'); } });
  await assert.rejects(service.handle(event()), /socket hang up/);
  assert.deepEqual(calls.find(([k]) => k === 'error'), ['error', 'PUSH', 'socket hang up']);
  // Email tetap dikirim walau push gagal.
  assert.ok(calls.some(([k, id]) => k === 'sent' && id === 'EMAIL'));
});

test('giveUp: tanpa eventId tidak menyentuh database; gagal menandai hanya dicatat', async () => {
  const quiet = setup();
  await quiet.service.giveUp(null, new Error('x'));
  await quiet.service.giveUp({}, new Error('x'));
  assert.equal(quiet.calls.length, 0);

  const failing = setup({ failMark: true });
  await assert.doesNotReject(failing.service.giveUp({ eventId: 'evt' }, new Error('jatah habis')));
  const entry = failing.logger.entries.find((e) => e.level === 'error');
  assert.equal(entry.msg, 'gagal menandai notifikasi FAILED');
  assert.equal(entry.obj.eventId, 'evt');
});

test('pengumuman dengan traceId null: log tanpa traceId', async () => {
  const topics = [];
  const { service, logger } = setup();
  service.pushSender = { sendToTopic: async (topic, message) => topics.push({ topic, message }) };
  let bindings;
  logger.child = (b) => ((bindings = b), logger);
  const result = await service.handle({
    eventId: '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d',
    eventType: 'announcement.published',
    version: 1,
    occurredAt: '2026-12-29T01:00:00.000Z',
    traceId: null,
    data: { announcementId: 'promo1', title: 'Promo', body: 'Bunga spesial', category: 'PROMO' },
  });
  assert.equal(result, 'SENT');
  assert.equal(bindings.traceId, undefined);
  assert.equal(topics[0].topic, 'announcements');
});
