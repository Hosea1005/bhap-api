import test from 'node:test';
import assert from 'node:assert/strict';

import NotificationService, { NotificationInProgressError } from '../src/notifications/notificationService.js';
import { InvalidEventError } from '../src/notifications/applicationEvent.js';

const silent = { child: () => silent, info() {}, debug() {}, warn() {}, error() {} };

const event = (data = {}) => ({
  eventId: '6f1c2b1e-2a51-4b1f-9b0a-1f2e3d4c5b6a',
  eventType: 'application.status_changed',
  version: 1,
  source: 'bhap-api',
  occurredAt: '2026-12-07T01:02:03.000Z',
  traceId: 'trace-123',
  data: {
    applicationsId: 42,
    applicationNumber: 'KPR-2026-000042',
    fromStatus: null,
    toStatus: 'SUBMITTED',
    applicant: { appUsersId: 7, name: 'Andi', email: 'andi@example.com' },
    ...data,
  },
});

function setup({ existing = null, send, claim = true, latest = null } = {}) {
  const calls = [];
  const sent = [];
  const notifications = {
    findByEvent: async () => (calls.some(([k]) => k === 'claim') ? latest : existing),
    claim: async (id, lease) => (calls.push(['claim', id, lease]), claim),
    createPending: async (row) => (calls.push(['create', row]), { notificationsId: 1, status: 'PENDING' }),
    markSent: async (id) => calls.push(['sent', id]),
    recordAttemptError: async (id, msg) => calls.push(['error', id, msg]),
    markFailed: async (id, msg) => calls.push(['failed', id, msg]),
  };
  const emailSender = { send: send ?? (async (m) => sent.push(m)) };
  const service = new NotificationService({ notifications, emailSender, appBaseUrl: 'http://app.test', logger: silent });
  return { service, calls, sent };
}

test('pengajuan baru: email terkirim ke pemohon dan dicatat SENT', async () => {
  const { service, calls, sent } = setup();
  assert.equal(await service.handle(event()), 'SENT');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'andi@example.com');
  assert.match(sent[0].subject, /KPR-2026-000042/);
  assert.match(sent[0].text, /http:\/\/app\.test\/pengajuan\/42/);
  const [, row] = calls.find(([kind]) => kind === 'create');
  assert.equal(row.template, 'APPLICATION_SUBMITTED');
  assert.equal(row.recipientUserId, 7);
  assert.equal(row.traceId, 'trace-123');
  assert.deepEqual(calls.at(-1), ['sent', 1]);
});

test('event yang sudah SENT tidak dikirim lagi (pengiriman ganda RabbitMQ)', async () => {
  const { service, sent, calls } = setup({ existing: { notificationsId: 1, status: 'SENT' } });
  assert.equal(await service.handle(event()), 'DUPLICATE');
  assert.equal(sent.length, 0);
  assert.deepEqual(calls, []);
});

test('percobaan sebelumnya gagal (PENDING): dikirim ulang tanpa membuat baris baru', async () => {
  const { service, sent, calls } = setup({ existing: { notificationsId: 9, status: 'PENDING' } });
  assert.equal(await service.handle(event()), 'SENT');
  assert.equal(sent.length, 1);
  assert.deepEqual(calls, [['claim', 9, 60], ['sent', 9]]);
});

test('SMTP gagal: percobaan dicatat lalu error diteruskan supaya dicoba lagi', async () => {
  const { service, calls } = setup({
    send: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  await assert.rejects(service.handle(event()), /ECONNREFUSED/);
  assert.deepEqual(calls.at(-1), ['error', 1, 'ECONNREFUSED']);
});

test('CREDIT_SCORING dilewati tanpa menyentuh database', async () => {
  const { service, sent, calls } = setup();
  assert.equal(await service.handle(event({ fromStatus: 'DOCUMENT_VERIFICATION', toStatus: 'CREDIT_SCORING' })), 'SKIPPED');
  assert.equal(sent.length, 0);
  assert.deepEqual(calls, []);
});

test('event rusak ditolak sebagai InvalidEventError (langsung DLQ, bukan retry)', async () => {
  const { service } = setup();
  const broken = event();
  delete broken.data.applicant.email;
  await assert.rejects(service.handle(broken), InvalidEventError);
  await assert.rejects(service.handle({ ...event(), version: 2 }), InvalidEventError);
});

test('giveUp menandai FAILED dan tidak pernah melempar', async () => {
  const { service, calls } = setup();
  await service.giveUp(event(), new Error('habis'));
  assert.deepEqual(calls, [['failed', event().eventId, 'habis']]);
  await service.giveUp(null, new Error('x'));
});

test('dua salinan bersamaan: yang kalah klaim tidak mengirim, dicoba lagi nanti', async () => {
  const { service, sent } = setup({ claim: false, latest: { notificationsId: 1, status: 'SENDING' } });
  await assert.rejects(service.handle(event()), NotificationInProgressError);
  assert.equal(sent.length, 0);
});

test('kalah klaim tapi pemenangnya sudah selesai -> DUPLICATE, tanpa retry', async () => {
  const { service, sent } = setup({ claim: false, latest: { notificationsId: 1, status: 'SENT' } });
  assert.equal(await service.handle(event()), 'DUPLICATE');
  assert.equal(sent.length, 0);
});

const registered = (data = {}) => ({
  eventId: '0b8a7c1d-1111-4222-8333-944455556666',
  eventType: 'user.registered',
  version: 1,
  source: 'bhap-api',
  occurredAt: '2026-12-10T02:46:00.000Z',
  traceId: 'trace-reg',
  data: { appUsersId: 15, name: 'Budi Santoso', email: 'budi@example.com', ...data },
});

test('registrasi berhasil: email selamat datang terkirim ke pengguna baru', async () => {
  const { service, calls, sent } = setup();
  assert.equal(await service.handle(registered()), 'SENT');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'budi@example.com');
  assert.match(sent[0].subject, /Registrasi akun BHAP KPR BNI berhasil/);
  assert.match(sent[0].text, /10 Desember 2026, 09\.46 WIB/);
  const [, row] = calls.find(([kind]) => kind === 'create');
  assert.equal(row.template, 'USER_REGISTERED');
  assert.equal(row.eventType, 'user.registered');
  assert.equal(row.recipientUserId, 15);
  assert.equal(row.recipientEmail, 'b***@example.com');
  assert.equal(sent[0].to, 'budi@example.com');
  assert.equal(row.referenceId, null);
  assert.deepEqual(calls.at(-1), ['sent', 1]);
});

test('event registrasi tanpa email atau eventType asing ditolak (DLQ)', async () => {
  const { service } = setup();
  const broken = registered();
  delete broken.data.email;
  await assert.rejects(service.handle(broken), InvalidEventError);
  await assert.rejects(service.handle({ ...registered(), eventType: 'user.deleted' }), InvalidEventError);
});

test('status baru (pemutus dan akad) diterima; event lama tanpa akad tetap sah', async () => {
  const { parseApplicationEvent } = await import('../src/notifications/applicationEvent.js');
  for (const [fromStatus, toStatus] of [
    ['UNDER_REVIEW', 'PENDING_APPROVAL'],
    ['PENDING_APPROVAL', 'APPROVED'],
    ['APPROVED', 'AKAD_SCHEDULED'],
    ['AKAD_SCHEDULED', 'AKAD_SCHEDULED'],
    ['AKAD_SCHEDULED', 'COMPLETED'],
  ]) {
    const parsed = parseApplicationEvent(event({ fromStatus, toStatus }));
    assert.equal(parsed.data.toStatus, toStatus);
  }
  const withAkad = parseApplicationEvent(event({
    fromStatus: 'APPROVED', toStatus: 'AKAD_SCHEDULED',
    akad: { scheduledAt: '2026-12-14T03:00:00.000Z', branchName: 'KC Bekasi (dummy)' },
  }));
  assert.equal(withAkad.data.akad.branchName, 'KC Bekasi (dummy)');
  assert.equal(parseApplicationEvent(event()).data.akad, undefined);
  assert.throws(
    () => parseApplicationEvent(event({ toStatus: 'AKAD_SCHEDULED', akad: { scheduledAt: 'besok', branchName: 'X' } })),
    InvalidEventError
  );
});

test('perpindahan ke PENDING_APPROVAL tidak mengirim apa pun', async () => {
  const { service, sent, calls } = setup();
  await service.handle(event({ fromStatus: 'UNDER_REVIEW', toStatus: 'PENDING_APPROVAL' }));
  assert.deepEqual(sent, []);
  assert.deepEqual(calls, []);
});
