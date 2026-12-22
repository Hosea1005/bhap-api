import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';

import NotificationService from '../src/notifications/notificationService.js';
import { InvalidEventError } from '../src/notifications/applicationEvent.js';
import { renderAnnouncementPush } from '../src/notifications/templates.js';
import { ROUTING_KEYS } from '../src/messaging/topology.js';
import FcmPushSender from '../src/push/FcmPushSender.js';

const silent = { child: () => silent, info() {}, debug() {}, warn() {}, error() {} };

const event = (data = {}) => ({
  eventId: '0b6f3a8e-4d2c-4f7a-9e1b-2c3d4e5f6a7b',
  eventType: 'announcement.published',
  version: 1,
  source: 'bhap-api',
  occurredAt: '2026-12-22T03:00:00.000Z',
  traceId: 'trace-ann',
  data: {
    announcementId: 'AbC123xyz',
    title: 'Libur Natal',
    body: 'Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.',
    category: 'INFO',
    ...data,
  },
});

function setup({ pushSender } = {}) {
  const touched = [];
  const notifications = new Proxy({}, { get: (_t, name) => async () => touched.push(name) });
  const topics = [];
  const sender = pushSender === undefined
    ? { send: async () => assert.fail('bukan push per HP'), sendToTopic: async (topic, message) => topics.push({ topic, message }) }
    : pushSender;
  const service = new NotificationService({
    notifications, emailSender: { send: async () => assert.fail('pengumuman tanpa email') },
    pushSender: sender, announcementTopic: 'announcements', appBaseUrl: 'http://app.test', logger: silent,
  });
  return { service, topics, touched };
}

test('pengumuman: satu push ke topik, tanpa email dan tanpa baris gry_notifications', async () => {
  const { service, topics, touched } = setup();
  assert.equal(await service.handle(event()), 'SENT');
  assert.equal(topics.length, 1);
  assert.equal(topics[0].topic, 'announcements');
  assert.deepEqual(topics[0].message, {
    title: 'Libur Natal',
    body: 'Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.',
    data: { type: 'ANNOUNCEMENT', announcementId: 'AbC123xyz', category: 'INFO' },
  });
  assert.deepEqual(touched, []);
});

test('FCM gagal: dilempar supaya dicoba lagi; tanpa pengirim push: SKIPPED', async () => {
  const failing = setup({ pushSender: { sendToTopic: async () => { throw new Error('UNAVAILABLE'); } } });
  await assert.rejects(failing.service.handle(event()), /UNAVAILABLE/);
  assert.equal(await setup({ pushSender: null }).service.handle(event()), 'SKIPPED');
});

test('event pengumuman rusak ditolak (DLQ)', async () => {
  const { service } = setup();
  await assert.rejects(service.handle(event({ announcementId: '../users' })), InvalidEventError);
  await assert.rejects(service.handle(event({ category: 'LAIN' })), InvalidEventError);
});

test('teks push dipendekkan dan spasi dirapikan; routing key terdaftar', () => {
  const long = renderAnnouncementPush(event({ body: `Baris satu\n\n${'x'.repeat(300)}` }).data);
  assert.equal(long.body.length, 150);
  assert.ok(long.body.startsWith('Baris satu x'));
  assert.ok(long.body.endsWith('…'));
  assert.ok(ROUTING_KEYS.includes('announcement.published'));
});

test('FCM: push topik memakai field topic, bukan token', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = { project_id: 'bhap-test', client_email: 'p@bhap-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  const sent = [];
  let reply = { ok: true, status: 200, json: async () => ({ name: 'm/1' }) };
  const fetch = async (url, init) => {
    if (url.startsWith('https://oauth2.googleapis.com/')) return { ok: true, status: 200, json: async () => ({ access_token: 'a', expires_in: 3600 }) };
    sent.push(JSON.parse(init.body).message);
    return reply;
  };
  const sender = new FcmPushSender(account, { fetch });
  await sender.sendToTopic('announcements', { title: 'T', body: 'B', data: { type: 'ANNOUNCEMENT' } });
  assert.equal(sent[0].topic, 'announcements');
  assert.equal('token' in sent[0], false);
  assert.deepEqual(sent[0].notification, { title: 'T', body: 'B' });

  reply = { ok: false, status: 503, statusText: '503', json: async () => ({ error: { status: 'UNAVAILABLE', message: 'later' } }) };
  await assert.rejects(sender.sendToTopic('announcements', { title: 'T', body: 'B', data: {} }), /push topik announcements gagal: UNAVAILABLE/);
});
