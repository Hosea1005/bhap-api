import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';

import FirestoreClient, { encodeValue, decodeValue, FirestoreError } from '../../src/integrations/firebase/FirestoreClient.js';
import GoogleServiceAccountToken from '../../src/integrations/firebase/GoogleServiceAccountToken.js';
import { isAnnouncementVisible, compareAnnouncements } from '../../src/rules/announcement.js';

const BASE = 'https://firestore.googleapis.com/v1/projects/demo/databases/(default)/documents';

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body, headers: init.headers });
    const { status = 200, json = {} } = (await handler(calls.at(-1))) ?? {};
    return { ok: status < 300, status, statusText: String(status), json: async () => json };
  };
  fn.calls = calls;
  return fn;
}

const token = { get: async () => 'tok', reset() { this.resetCalled = true; } };
const doc = (id, fields) => ({ name: `projects/demo/databases/(default)/documents/announcements/${id}`, fields });

test('nilai Firestore: encode dan decode bolak-balik', () => {
  const when = new Date('2027-01-01T00:00:00.000Z');
  for (const value of ['teks', true, false, 7, 1.5, null]) assert.deepEqual(decodeValue(encodeValue(value)), value);
  assert.deepEqual(encodeValue(when), { timestampValue: '2027-01-01T00:00:00.000Z' });
  assert.equal(decodeValue(encodeValue(when)).getTime(), when.getTime());
  assert.deepEqual(encodeValue(3), { integerValue: '3' });
  assert.throws(() => encodeValue({}), TypeError);
});

test('create, get, update, remove, list memakai path dan updateMask yang benar', async () => {
  const fetch = fakeFetch(({ method, url }) => {
    if (method === 'POST') return { json: doc('abc', { title: { stringValue: 'Halo' } }) };
    if (url.includes('pageToken')) return { json: { documents: [doc('b', {})] } };
    if (method === 'GET' && url.includes('?')) return { json: { documents: [doc('a', {})], nextPageToken: 'p2' } };
    return { json: doc('abc', { isActive: { booleanValue: true } }) };
  });
  const db = new FirestoreClient({ projectId: 'demo', token, fetch });

  assert.deepEqual(await db.create('announcements', { title: 'Halo' }), { id: 'abc', title: 'Halo' });
  assert.equal(fetch.calls[0].url, `${BASE}/announcements`);
  assert.deepEqual(fetch.calls[0].body, { fields: { title: { stringValue: 'Halo' } } });
  assert.equal(fetch.calls[0].headers.authorization, 'Bearer tok');

  await db.update('announcements', 'abc', { isActive: true, title: 'X' });
  const patch = new URL(fetch.calls[1].url);
  assert.equal(fetch.calls[1].method, 'PATCH');
  assert.deepEqual(patch.searchParams.getAll('updateMask.fieldPaths'), ['isActive', 'title']);
  assert.equal(patch.searchParams.get('currentDocument.exists'), 'true');

  assert.deepEqual((await db.list('announcements')).map((d) => d.id), ['a', 'b']);
  assert.equal(await db.remove('announcements', 'abc'), true);
});

test('dokumen tidak ada -> null/false; database belum dibuat dan gangguan lain -> FirestoreError', async () => {
  let reply = { status: 404, json: { error: { status: 'NOT_FOUND', message: 'Document not found.' } } };
  const db = new FirestoreClient({ projectId: 'demo', token, fetch: fakeFetch(() => reply) });
  assert.equal(await db.get('announcements', 'x'), null);
  assert.equal(await db.update('announcements', 'x', { title: 'a' }), null);
  assert.equal(await db.remove('announcements', 'x'), false);

  reply = { status: 404, json: { error: { status: 'NOT_FOUND', message: 'The database (default) does not exist for project demo' } } };
  await assert.rejects(db.get('announcements', 'x'), FirestoreError);

  reply = { status: 403, json: { error: { status: 'PERMISSION_DENIED', message: 'no' } } };
  await assert.rejects(db.list('announcements'), /PERMISSION_DENIED/);

  reply = { status: 401, json: {} };
  token.resetCalled = false;
  await assert.rejects(db.list('announcements'), FirestoreError);
  assert.equal(token.resetCalled, true);
});

test('token service account: JWT ditandatangani, dipakai ulang sampai hampir kedaluwarsa', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = { client_email: 'sa@demo.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  let clock = 1_000_000_000_000;
  const fetch = fakeFetch(() => ({ json: { access_token: `t${fetch.calls.length}`, expires_in: 3600 } }));
  const auth = new GoogleServiceAccountToken(account, { scope: 'scope-x', fetch, now: () => clock });

  assert.equal(await auth.get(), 't1');
  const assertion = fetch.calls[0].body.get('assertion');
  const [header, claims, signature] = assertion.split('.');
  const verified = createVerify('RSA-SHA256').update(`${header}.${claims}`).verify(publicKey, signature, 'base64url');
  assert.equal(verified, true);
  const payload = JSON.parse(Buffer.from(claims, 'base64url').toString());
  assert.equal(payload.iss, account.client_email);
  assert.equal(payload.scope, 'scope-x');
  assert.equal(payload.exp - payload.iat, 3600);

  assert.equal(await auth.get(), 't1');
  clock += 56 * 60_000;
  assert.equal(await auth.get(), 't2');
  auth.reset();
  assert.equal(await auth.get(), 't3');
  assert.throws(() => new GoogleServiceAccountToken({}, { scope: 'x' }), /client_email/);
});

test('aturan tampil dan urutan pengumuman', () => {
  const now = new Date('2027-01-10T00:00:00Z');
  const base = { isActive: true, expiresAt: null, isPinned: false };
  assert.equal(isAnnouncementVisible(base, now), true);
  assert.equal(isAnnouncementVisible({ ...base, isActive: false }, now), false);
  assert.equal(isAnnouncementVisible({ ...base, expiresAt: new Date('2027-01-09T00:00:00Z') }, now), false);
  assert.equal(isAnnouncementVisible({ ...base, expiresAt: new Date('2027-01-11T00:00:00Z') }, now), true);

  const at = (day, extra = {}) => ({ ...base, publishedAt: new Date(`2027-01-0${day}T00:00:00Z`), ...extra });
  const sorted = [at(1, { id: 'lama' }), at(3, { id: 'baru' }), at(2, { id: 'pin', isPinned: true })].sort(compareAnnouncements);
  assert.deepEqual(sorted.map((a) => a.id), ['pin', 'baru', 'lama']);
});

test('Firestore: jenis nilai lain jadi null; gagal ambil token atau jaringan -> FirestoreError', async () => {
  assert.equal(decodeValue({ mapValue: { fields: {} } }), null);
  assert.equal(decodeValue(undefined), null);

  const noToken = new FirestoreClient({ projectId: 'demo', token: { get: async () => { throw new Error('login Google gagal: HTTP 400'); } }, fetch: fakeFetch(() => ({})) });
  await assert.rejects(noToken.get('announcements', 'a'), (e) => e instanceof FirestoreError && /login Google gagal/.test(e.message));

  const offline = new FirestoreClient({ projectId: 'demo', token, fetch: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(offline.list('announcements'), (e) => e instanceof FirestoreError && e.message === 'jaringan: fetch failed');
});

test('token service account: login Google ditolak atau tanpa access_token -> error; expires_in default 1 jam', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = { client_email: 'sa@demo.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  const denied = new GoogleServiceAccountToken(account, { scope: 's', fetch: fakeFetch(() => ({ status: 400, json: { error: 'invalid_grant' } })) });
  await assert.rejects(denied.get(), /login Google gagal: HTTP 400 invalid_grant/);
  const empty = new GoogleServiceAccountToken(account, { scope: 's', fetch: fakeFetch(() => ({ json: {} })) });
  await assert.rejects(empty.get(), /login Google gagal: HTTP 200$/);
  const brokenJson = new GoogleServiceAccountToken(account, { scope: 's', fetch: async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('bukan json'); } }) });
  await assert.rejects(brokenJson.get(), /HTTP 502$/);

  let clock = 0;
  const fetch = fakeFetch(() => ({ json: { access_token: `t${fetch.calls.length}` } }));
  const auth = new GoogleServiceAccountToken(account, { scope: 's', fetch, now: () => clock });
  assert.equal(await auth.get(), 't1');
  clock += 50 * 60_000;
  assert.equal(await auth.get(), 't1', 'tanpa expires_in dianggap 3600 detik');
});
