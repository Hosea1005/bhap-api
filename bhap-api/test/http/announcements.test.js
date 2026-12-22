import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import User from '../../src/models/User.js';
import AnnouncementRepository from '../../src/repositories/announcementRepository.js';

/** Firestore di memori dengan kontrak FirestoreClient. */
function memoryFirestore() {
  const docs = new Map();
  let seq = 0;
  return {
    docs,
    failNext: false,
    async create(_c, data) { this.check(); const id = `doc${++seq}`; docs.set(id, { ...data }); return { id, ...data }; },
    async get(_c, id) { this.check(); return docs.has(id) ? { id, ...docs.get(id) } : null; },
    async update(_c, id, data) { this.check(); if (!docs.has(id)) return null; Object.assign(docs.get(id), data); return { id, ...docs.get(id) }; },
    async remove(_c, id) { this.check(); return docs.delete(id); },
    async list() { this.check(); return [...docs].map(([id, d]) => ({ id, ...d })); },
    check() { if (this.failNext) { this.failNext = false; throw new Error('PERMISSION_DENIED'); } },
  };
}

async function startApp(t, { configured = true } = {}) {
  const container = await buildContainer();
  const users = {
    admin: new User({ appUsersId: 1, role: 'ADMIN', isActive: true }),
    nasabah: new User({ appUsersId: 7, role: 'NASABAH', isActive: true }),
  };
  container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
  container.repositories.users.findById = async (id) => users[id] ?? null;

  const firestore = memoryFirestore();
  const events = [];
  const outbox = { failNext: false, async addAnnouncementPublished(payload) { if (this.failNext) throw new Error('db mati'); events.push(payload); } };
  const service = container.services.announcementService;
  service.announcements = new AnnouncementRepository({ firestore: configured ? firestore : null });
  service.outbox = outbox;

  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (method, path, { token, body } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    return { status: res.status, json: res.status === 204 ? null : await res.json() };
  };
  return { call, firestore, events, outbox };
}

const NEW = { title: 'Libur Natal', body: 'Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.', category: 'INFO' };

test('admin membuat pengumuman: tersimpan di Firestore, push dicatat di outbox, tampil publik', async (t) => {
  const { call, firestore, events } = await startApp(t);

  const created = await call('POST', '/announcements', { token: 'admin', body: { ...NEW, isPinned: true } });
  assert.equal(created.status, 201);
  const { data } = created.json;
  assert.match(data.announcementId, /^doc\d+$/);
  assert.equal(data.isActive, true);
  assert.equal(data.pushQueued, true);
  assert.ok(data.publishedAt);

  const stored = firestore.docs.get(data.announcementId);
  assert.equal(stored.title, NEW.title);
  assert.ok(stored.publishedAt instanceof Date);
  assert.equal('createdBy' in stored, false, 'dokumen publik tanpa data admin');
  assert.deepEqual(events, [{ announcementId: data.announcementId, title: NEW.title, body: NEW.body, category: 'INFO' }]);

  const listed = await call('GET', '/announcements');
  assert.equal(listed.status, 200);
  assert.equal(listed.json.data.length, 1);
  assert.deepEqual(Object.keys(listed.json.data[0]).sort(),
    ['announcementId', 'body', 'category', 'expiresAt', 'isPinned', 'publishedAt', 'title']);
  assert.equal((await call('GET', `/announcements/${data.announcementId}`)).status, 200);
});

test('nonaktif: tanpa push, tersembunyi dari publik; diaktifkan dengan notify mengirim push', async (t) => {
  const { call, events } = await startApp(t);
  const { json } = await call('POST', '/announcements', { token: 'admin', body: { ...NEW, isActive: false } });
  const id = json.data.announcementId;
  assert.equal(json.data.pushQueued, false);
  assert.equal(json.data.publishedAt, null);
  assert.equal(events.length, 0);

  assert.equal((await call('GET', '/announcements')).json.data.length, 0);
  assert.equal((await call('GET', `/announcements/${id}`)).status, 404);
  assert.equal((await call('GET', `/announcements/${id}`, { token: 'admin' })).status, 200);
  assert.equal((await call('GET', '/announcements?includeInactive=true', { token: 'admin' })).json.data.length, 1);
  // includeInactive tanpa token ADMIN diabaikan.
  assert.equal((await call('GET', '/announcements?includeInactive=true')).json.data.length, 0);

  const activated = await call('PATCH', `/announcements/${id}`, { token: 'admin', body: { isActive: true, notify: true } });
  assert.equal(activated.status, 200);
  assert.ok(activated.json.data.publishedAt);
  assert.equal(activated.json.data.pushQueued, true);
  assert.equal(events.length, 1);

  // Ubah teks tanpa notify: tidak ada push lagi.
  const edited = await call('PATCH', `/announcements/${id}`, { token: 'admin', body: { title: 'Libur Natal 2026' } });
  assert.equal(edited.json.data.pushQueued, false);
  assert.equal(edited.json.data.publishedAt, activated.json.data.publishedAt);
  assert.equal(events.length, 1);
});

test('kedaluwarsa disaring; hapus; hak akses dan validasi', async (t) => {
  const { call, firestore } = await startApp(t);
  const { json } = await call('POST', '/announcements', { token: 'admin', body: NEW });
  const id = json.data.announcementId;
  firestore.docs.get(id).expiresAt = new Date(Date.now() - 1000);
  assert.equal((await call('GET', '/announcements')).json.data.length, 0);

  assert.equal((await call('POST', '/announcements', { token: 'nasabah', body: NEW })).status, 403);
  assert.equal((await call('POST', '/announcements', { body: NEW })).status, 401);
  const short = await call('POST', '/announcements', { token: 'admin', body: { ...NEW, title: 'Hi' } });
  assert.equal(short.status, 400);
  const past = await call('POST', '/announcements', { token: 'admin', body: { ...NEW, expiresAt: '2020-01-01T00:00:00+07:00' } });
  assert.equal(past.status, 400);
  assert.equal((await call('PATCH', `/announcements/${id}`, { token: 'admin', body: { notify: true } })).status, 400);
  assert.equal((await call('GET', '/announcements/a.b')).status, 400);

  assert.equal((await call('DELETE', `/announcements/${id}`, { token: 'admin' })).status, 204);
  assert.equal((await call('DELETE', `/announcements/${id}`, { token: 'admin' })).status, 404);
  assert.equal((await call('PATCH', `/announcements/${id}`, { token: 'admin', body: { title: 'Sudah dihapus' } })).status, 404);
});

test('outbox gagal: pengumuman tetap tersimpan; Firestore gagal atau belum dikonfigurasi: 503', async (t) => {
  const { call, firestore, outbox } = await startApp(t);
  outbox.failNext = true;
  const created = await call('POST', '/announcements', { token: 'admin', body: NEW });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.pushQueued, false);

  firestore.failNext = true;
  const down = await call('GET', '/announcements');
  assert.equal(down.status, 503);
  assert.equal(down.json.error.code, 'SERVICE_UNAVAILABLE');

  const other = await startApp(t, { configured: false });
  const off = await other.call('GET', '/announcements');
  assert.equal(off.status, 503);
  assert.match(off.json.error.message, /belum dikonfigurasi/);
});
