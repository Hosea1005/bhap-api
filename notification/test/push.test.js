import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';

import NotificationService from '../src/notifications/notificationService.js';
import { parseEvent } from '../src/notifications/applicationEvent.js';
import { renderApplicationStatusPush } from '../src/notifications/templates.js';
import FcmPushSender from '../src/push/FcmPushSender.js';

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
    fromStatus: 'UNDER_REVIEW',
    toStatus: 'APPROVED',
    applicant: { appUsersId: 7, name: 'Andi Wijaya', email: 'andi@example.com' },
    devices: [
      { pushToken: 'token-hp-satu-aaaaaa', platform: 'android' },
      { pushToken: 'token-hp-dua-bbbbbb', platform: 'ios' },
    ],
    ...data,
  },
});

/** Fake gry_notifications per saluran + pencatat pemanggilan. */
function setup({ pushResult, pushThrows, existing = {} } = {}) {
  const rows = new Map(Object.entries(existing)); // channel -> { notificationsId, status }
  const calls = [];
  let nextId = 1;
  const notifications = {
    findByEvent: async (eventId, channel = 'EMAIL') => rows.get(channel) ?? null,
    createPending: async (row) => {
      calls.push(['create', row.channel, row]);
      const record = { notificationsId: nextId++, status: 'PENDING' };
      rows.set(row.channel, record);
      return record;
    },
    claim: async () => true,
    markSent: async (id, note) => calls.push(['sent', id, note ?? null]),
    recordAttemptError: async (id, msg) => calls.push(['error', id, msg]),
    markFailedById: async (id, msg) => calls.push(['failed', id, msg]),
  };
  const emails = [];
  const pushes = [];
  const pushSender = {
    send: async (targets, message) => {
      pushes.push({ targets, message });
      if (pushThrows) throw pushThrows;
      return pushResult ?? { sent: targets.length, invalid: [], failed: [] };
    },
  };
  const service = new NotificationService({
    notifications,
    emailSender: { send: async (m) => emails.push(m) },
    pushSender,
    appBaseUrl: 'http://app.test',
    logger: silent,
  });
  return { service, calls, emails, pushes };
}

test('event dengan HP terdaftar: email dan push terkirim, masing-masing satu baris', async () => {
  const { service, calls, emails, pushes } = setup();
  assert.equal(await service.handle(event()), 'SENT');
  assert.equal(emails.length, 1);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].targets.length, 2);

  const created = calls.filter(([k]) => k === 'create');
  assert.deepEqual(created.map(([, channel]) => channel), ['EMAIL', 'PUSH']);
  const pushRow = created[1][2];
  assert.equal(pushRow.recipientEmail, null);
  assert.equal(pushRow.template, 'APPLICATION_APPROVED');
  assert.equal(pushRow.subject, pushes[0].message.title);
  assert.deepEqual(calls.filter(([k]) => k === 'sent'), [['sent', 1, null], ['sent', 2, null]]);
});

test('push tidak memuat nama atau email pemohon (tampil di layar kunci)', async () => {
  const { service, pushes } = setup();
  await service.handle(event());
  const text = JSON.stringify(pushes[0].message);
  assert.doesNotMatch(text, /Andi|andi@example\.com/);
  assert.deepEqual(pushes[0].message.data, {
    type: 'APPLICATION_STATUS',
    applicationsId: '42',
    applicationNumber: 'KPR-2026-000042',
    toStatus: 'APPROVED',
  });
});

test('tanpa HP terdaftar: hanya email, tidak ada baris PUSH', async () => {
  const { service, calls, pushes } = setup();
  assert.equal(await service.handle(event({ devices: [] })), 'SENT');
  assert.equal(pushes.length, 0);
  assert.deepEqual(calls.filter(([k]) => k === 'create').map(([, c]) => c), ['EMAIL']);
});

test('sebagian HP gagal: tetap SENT, HP yang gagal dicatat (token di-mask)', async () => {
  const { service, calls } = setup({
    pushResult: { sent: 1, invalid: [{ pushToken: 'token-hp-dua-bbbbbb', reason: 'UNREGISTERED: gone' }], failed: [] },
  });
  assert.equal(await service.handle(event()), 'SENT');
  const [, , note] = calls.find(([k, id]) => k === 'sent' && id === 2);
  assert.match(note, /1 terkirim; 1 token mati \(…bbbbbb UNREGISTERED/);
  assert.doesNotMatch(note, /token-hp-dua/);
});

test('semua token mati: PUSH langsung FAILED tanpa retry, email tetap terkirim', async () => {
  const { service, calls } = setup({
    pushResult: {
      sent: 0,
      invalid: [
        { pushToken: 'token-hp-satu-aaaaaa', reason: 'UNREGISTERED' },
        { pushToken: 'token-hp-dua-bbbbbb', reason: 'INVALID_ARGUMENT' },
      ],
      failed: [],
    },
  });
  assert.equal(await service.handle(event()), 'SENT');
  assert.ok(calls.some(([k, id]) => k === 'failed' && id === 2));
});

test('FCM gangguan sementara: email SENT, push dicatat lalu dilempar supaya dicoba lagi', async () => {
  const { service, calls } = setup({
    pushResult: { sent: 0, invalid: [], failed: [{ pushToken: 'token-hp-satu-aaaaaa', reason: 'UNAVAILABLE' }] },
  });
  await assert.rejects(service.handle(event()), /push gagal dikirim/);
  assert.deepEqual(calls.find(([k]) => k === 'sent'), ['sent', 1, null]);
  assert.ok(calls.some(([k, id]) => k === 'error' && id === 2));
});

test('retry sesudah push gagal: email yang sudah SENT tidak dikirim ulang', async () => {
  const { service, emails, pushes } = setup({
    existing: { EMAIL: { notificationsId: 1, status: 'SENT' }, PUSH: { notificationsId: 2, status: 'PENDING' } },
  });
  assert.equal(await service.handle(event()), 'SENT');
  assert.equal(emails.length, 0);
  assert.equal(pushes.length, 1);
});

test('retry karena email gagal: PUSH yang sudah FAILED tidak dikirim ulang ke FCM', async () => {
  const { service, emails, pushes } = setup({
    existing: { EMAIL: { notificationsId: 1, status: 'PENDING' }, PUSH: { notificationsId: 2, status: 'FAILED' } },
  });
  assert.equal(await service.handle(event()), 'SENT');
  assert.equal(emails.length, 1);
  assert.equal(pushes.length, 0);
});

test('email FAILED (mis. diputar ulang dari DLQ) tetap dicoba lagi', async () => {
  const { service, emails } = setup({ existing: { EMAIL: { notificationsId: 1, status: 'FAILED' } } });
  await service.handle(event({ devices: [] }));
  assert.equal(emails.length, 1);
});

test('semua saluran sudah SENT: DUPLICATE', async () => {
  const { service, emails, pushes } = setup({
    existing: { EMAIL: { notificationsId: 1, status: 'SENT' }, PUSH: { notificationsId: 2, status: 'SENT' } },
  });
  assert.equal(await service.handle(event()), 'DUPLICATE');
  assert.equal(emails.length + pushes.length, 0);
});

test('status tanpa template (CREDIT_SCORING): tanpa email maupun push', async () => {
  const { service, pushes } = setup();
  assert.equal(await service.handle(event({ fromStatus: 'DOCUMENT_VERIFICATION', toStatus: 'CREDIT_SCORING' })), 'SKIPPED');
  assert.equal(pushes.length, 0);
});

test('kontrak event: devices opsional (event lama) dan divalidasi', () => {
  const old = event();
  delete old.data.devices;
  assert.deepEqual(parseEvent(old).data.devices, []);
  assert.throws(() => parseEvent(event({ devices: [{ pushToken: 'x', platform: 'windows' }] })), /devices/);
});

test('template push perbaikan dokumen menyebut tenggat', () => {
  const push = renderApplicationStatusPush({
    applicationsId: 5,
    applicationNumber: 'KPR-1',
    toStatus: 'DOCUMENT_REVISION',
    revisionDueDate: '2026-12-19',
  });
  assert.equal(push.template, 'REVISION_REQUESTED');
  assert.match(push.body, /KPR-1 perlu perbaikan dokumen paling lambat 19 Desember 2026/);
});

// ---- FcmPushSender ----------------------------------------------------------

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const serviceAccount = {
  type: 'service_account',
  project_id: 'bhap-test',
  client_email: 'push@bhap-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
};

const json = (status, body) => ({ ok: status < 300, status, statusText: String(status), json: async () => body });

function fakeFcm(answers) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, init });
    if (url.startsWith('https://oauth2.googleapis.com/')) return json(200, { access_token: 'akses-1', expires_in: 3600 });
    const { message } = JSON.parse(init.body);
    return answers[message.token] ?? json(200, { name: 'projects/bhap-test/messages/1' });
  };
  return { fetch, requests };
}

test('FCM: login service account sekali (JWT RS256 sah), lalu kirim per HP', async () => {
  const { fetch, requests } = fakeFcm({});
  const sender = new FcmPushSender(serviceAccount, { fetch, now: () => 1_800_000_000_000 });
  const targets = [
    { pushToken: 'tok-a', platform: 'android' },
    { pushToken: 'tok-b', platform: 'ios' },
  ];
  const message = { title: 'Judul', body: 'Isi', data: { applicationsId: 42 } };
  assert.deepEqual(await sender.send(targets, message), { sent: 2, invalid: [], failed: [] });
  await sender.send(targets.slice(0, 1), message);

  const oauth = requests.filter((r) => r.url.startsWith('https://oauth2'));
  assert.equal(oauth.length, 1, 'access token dipakai ulang');
  const assertion = new URLSearchParams(oauth[0].init.body).get('assertion');
  const [header, claims, signature] = assertion.split('.');
  assert.ok(createVerify('RSA-SHA256').update(`${header}.${claims}`).verify(publicKey, signature, 'base64url'));
  const claimJson = JSON.parse(Buffer.from(claims, 'base64url').toString());
  assert.equal(claimJson.iss, serviceAccount.client_email);
  assert.equal(claimJson.scope, 'https://www.googleapis.com/auth/firebase.messaging');

  const send = requests.find((r) => r.url.includes('/messages:send'));
  assert.equal(send.url, 'https://fcm.googleapis.com/v1/projects/bhap-test/messages:send');
  assert.equal(send.init.headers.authorization, 'Bearer akses-1');
  const body = JSON.parse(send.init.body).message;
  assert.deepEqual(body.notification, { title: 'Judul', body: 'Isi' });
  assert.deepEqual(body.data, { applicationsId: '42' }, 'data FCM harus string');
});

test('FCM: UNREGISTERED = token mati, 503 = sementara', async () => {
  const { fetch } = fakeFcm({
    'tok-mati': json(404, {
      error: { status: 'NOT_FOUND', message: 'Requested entity was not found.', details: [{ errorCode: 'UNREGISTERED' }] },
    }),
    'tok-sibuk': json(503, { error: { status: 'UNAVAILABLE', message: 'try later' } }),
  });
  const sender = new FcmPushSender(serviceAccount, { fetch });
  const result = await sender.send(
    [
      { pushToken: 'tok-ok', platform: 'android' },
      { pushToken: 'tok-mati', platform: 'android' },
      { pushToken: 'tok-sibuk', platform: 'ios' },
    ],
    { title: 't', body: 'b', data: {} }
  );
  assert.equal(result.sent, 1);
  assert.deepEqual(result.invalid.map((x) => x.pushToken), ['tok-mati']);
  assert.match(result.invalid[0].reason, /^UNREGISTERED/);
  assert.deepEqual(result.failed.map((x) => x.pushToken), ['tok-sibuk']);
});

test('FCM: login gagal -> semua HP dianggap gagal sementara (dicoba lagi)', async () => {
  const fetch = async () => json(400, { error: 'invalid_grant' });
  const sender = new FcmPushSender(serviceAccount, { fetch });
  const result = await sender.send([{ pushToken: 'tok-a', platform: 'android' }], { title: 't', body: 'b', data: {} });
  assert.equal(result.sent, 0);
  assert.match(result.failed[0].reason, /oauth: HTTP 400 invalid_grant/);
  assert.doesNotMatch(result.failed[0].reason, /PRIVATE KEY/);
});

test('FCM: service account tanpa kunci ditolak saat start', () => {
  assert.throws(() => new FcmPushSender({ project_id: 'x', client_email: 'y' }), /private_key/);
});
