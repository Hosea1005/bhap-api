import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';

import FcmPushSender from '../src/push/FcmPushSender.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const serviceAccount = {
  project_id: 'bhap-test',
  client_email: 'push@bhap-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
};

const reply = (status, body, statusText = `status ${status}`) => ({
  ok: status < 300,
  status,
  statusText,
  json: body === undefined ? async () => { throw new SyntaxError('bukan JSON'); } : async () => body,
});

const target = [{ pushToken: 'tok-1', platform: 'android' }];
const message = { title: 't', body: 'b' };

function fcm(sendAnswers, { token = () => reply(200, { access_token: 'akses', expires_in: 3600 }) } = {}) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, init });
    if (url.startsWith('https://oauth2.googleapis.com/')) return token();
    const answer = sendAnswers.shift();
    if (answer instanceof Error) throw answer;
    return answer ?? reply(200, {});
  };
  return { fetch, requests };
}

test('tanpa perangkat: tidak login dan tidak mengirim apa-apa', async () => {
  const { fetch, requests } = fcm([]);
  const sender = new FcmPushSender(serviceAccount, { fetch });
  assert.deepEqual(await sender.send([], message), { sent: 0, invalid: [], failed: [] });
  assert.equal(requests.length, 0);
});

test('pesan tanpa data: field data FCM berupa objek kosong', async () => {
  const { fetch, requests } = fcm([]);
  await new FcmPushSender(serviceAccount, { fetch }).send(target, message);
  const body = JSON.parse(requests.at(-1).init.body).message;
  assert.deepEqual(body.data, {});
  assert.equal(body.token, 'tok-1');
  assert.equal(body.android.priority, 'high');
});

test('gangguan jaringan: gagal sementara (boleh dicoba lagi)', async () => {
  const { fetch } = fcm([new Error('ECONNRESET')]);
  const result = await new FcmPushSender(serviceAccount, { fetch }).send(target, message);
  assert.deepEqual(result.failed, [{ pushToken: 'tok-1', reason: 'jaringan: ECONNRESET' }]);
});

test('balasan error bukan JSON: kode HTTP_<status> dan statusText dipakai', async () => {
  const { fetch } = fcm([reply(502, undefined, 'Bad Gateway')]);
  const result = await new FcmPushSender(serviceAccount, { fetch }).send(target, message);
  assert.deepEqual(result.failed, [{ pushToken: 'tok-1', reason: 'HTTP_502: Bad Gateway' }]);
});

test('401: access token dibuang sehingga kiriman berikutnya login ulang', async () => {
  const { fetch, requests } = fcm([reply(401, { error: { status: 'UNAUTHENTICATED', message: 'expired' } })]);
  const sender = new FcmPushSender(serviceAccount, { fetch });
  const first = await sender.send(target, message);
  assert.match(first.failed[0].reason, /^UNAUTHENTICATED: expired/);
  await sender.send(target, message);
  assert.equal(requests.filter((r) => r.url.startsWith('https://oauth2')).length, 2);
});

test('token tanpa expires_in dianggap berlaku 1 jam; kedaluwarsa -> login ulang', async () => {
  let now = 1_800_000_000_000;
  const { fetch, requests } = fcm([], { token: () => reply(200, { access_token: 'akses' }) });
  const sender = new FcmPushSender(serviceAccount, { fetch, now: () => now });
  await sender.send(target, message);
  now += 54 * 60_000;
  await sender.send(target, message);
  assert.equal(requests.filter((r) => r.url.startsWith('https://oauth2')).length, 1, 'masih berlaku');
  now += 2 * 60_000;
  await sender.send(target, message);
  assert.equal(requests.filter((r) => r.url.startsWith('https://oauth2')).length, 2, 'kurang dari 5 menit tersisa');
});

test('login: balasan bukan JSON atau tanpa access_token ditolak', async () => {
  for (const token of [() => reply(500, undefined), () => reply(200, {})]) {
    const { fetch } = fcm([], { token });
    const result = await new FcmPushSender(serviceAccount, { fetch }).send(target, message);
    assert.match(result.failed[0].reason, /^oauth: HTTP (500|200)$/);
  }
});

test('push topik gagal: dilempar dengan alasan dari FCM', async () => {
  const { fetch } = fcm([reply(400, { error: { status: 'INVALID_ARGUMENT', message: 'bad topic' } })]);
  await assert.rejects(
    new FcmPushSender(serviceAccount, { fetch }).sendToTopic('x y', message),
    /push topik x y gagal: INVALID_ARGUMENT: bad topic/
  );
});
