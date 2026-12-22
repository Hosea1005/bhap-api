// Contoh respons folder "R Pengumuman". Dihasilkan dari aplikasi Express yang
// sama dengan server; token, Firestore, dan outbox diganti data di memori,
// jam dibekukan supaya hasilnya tetap. Tidak membuka koneksi database dan
// tidak menyentuh Firebase. Contoh sukses hanya ditambahkan bila belum ada
// hasil run asli.
//   node scripts/postman/add-announcement-examples.mjs <collection.json> .
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.LOKI_HOST = '';
process.env.LOG_LEVEL = 'fatal';

const [file, apiDir] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(path.join(apiDir, p)).href);
const { createApp } = await load('src/app.js');
const { buildContainer } = await load('src/container.js');
const { default: User } = await load('src/models/User.js');
const { default: AnnouncementRepository } = await load('src/repositories/announcementRepository.js');

const collection = JSON.parse(fs.readFileSync(file, 'utf8'));
const folder = collection.item.find((f) => f.name === 'R Pengumuman');
if (!folder) throw new Error('folder "R Pengumuman" tidak ada di collection');

const container = await buildContainer();
const users = {
  admin: new User({ appUsersId: 1, role: 'ADMIN', isActive: true }),
  nasabah: new User({ appUsersId: 7, role: 'NASABAH', isActive: true }),
};
container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
container.repositories.users.findById = async (id) => users[id] ?? null;

const NOW = new Date('2026-12-22T03:00:00.000Z');
const docs = new Map();
const ids = ['Q8m2s7Lx0fK3pZ1aBcDe', 'Hn4tW9eR2yU6iO0pAsDf'];
const firestore = {
  async create(_c, data) { const id = ids[docs.size]; docs.set(id, { ...data }); return { id, ...data }; },
  async get(_c, id) { return docs.has(id) ? { id, ...docs.get(id) } : null; },
  async update(_c, id, data) { if (!docs.has(id)) return null; Object.assign(docs.get(id), data); return { id, ...docs.get(id) }; },
  async remove(_c, id) { return docs.delete(id); },
  async list() { return [...docs].map(([id, d]) => ({ id, ...d })); },
};
const service = container.services.announcementService;
const configured = new AnnouncementRepository({ firestore });
service.announcements = configured;
service.outbox = { addAnnouncementPublished: async () => {} };
service.now = () => NOW;

const server = createApp(container).listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const ID = ids[0];
const NEW = { title: 'Libur Natal', body: 'Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.', category: 'INFO', isPinned: true, expiresAt: null, notify: true };

// Urutan = urutan run: buat dua, lihat, nonaktifkan, hapus.
const PLAN = [
  ['R3 ·', '201 · Pengumuman dibuat', { method: 'POST', url: '/announcements', token: 'admin', body: NEW }],
  ['R3 ·', '201 · Disimpan nonaktif, tanpa push', { method: 'POST', url: '/announcements', token: 'admin',
    body: { title: 'Promo bunga 2027', body: 'Bunga fixed 3,75% untuk pengajuan Januari 2027.', category: 'PROMO', isActive: false } }],
  ['R3 ·', '400 · Judul terlalu pendek', { method: 'POST', url: '/announcements', token: 'admin', body: { ...NEW, title: 'Hi' } }],
  ['R3 ·', '403 · Token NASABAH', { method: 'POST', url: '/announcements', token: 'nasabah', body: NEW }],
  ['R3 ·', '503 · Firestore belum dikonfigurasi', { method: 'POST', url: '/announcements', token: 'admin', body: NEW, offline: true }],
  ['R1 · Daftar pengumuman (publik)', '200 · Yang tampil', { method: 'GET', url: '/announcements' }],
  ['R1 · Semua pengumuman (admin)', '200 · Termasuk nonaktif', { method: 'GET', url: '/announcements?includeInactive=true', token: 'admin' }],
  ['R2 ·', '200 · Detail', { method: 'GET', url: `/announcements/${ID}` }],
  ['R2 ·', '404 · Nonaktif atau tidak ada', { method: 'GET', url: `/announcements/${ids[1]}` }],
  ['R4 ·', '200 · Dinonaktifkan', { method: 'PATCH', url: `/announcements/${ID}`, token: 'admin', body: { isActive: false } }],
  ['R4 ·', '400 · Hanya notify', { method: 'PATCH', url: `/announcements/${ID}`, token: 'admin', body: { notify: true } }],
  ['R5 ·', '204 · Dihapus', { method: 'DELETE', url: `/announcements/${ID}`, token: 'admin' }],
  ['R5 ·', '404 · Sudah tidak ada', { method: 'DELETE', url: `/announcements/${ID}`, token: 'admin' }],
];

async function call({ method, url, token, body, offline }) {
  service.announcements = offline ? new AnnouncementRepository({ firestore: null }) : configured;
  const res = await fetch(base + url, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!text) return { res, body: '' };
  const json = JSON.parse(text);
  if (json.error?.traceId) json.error.traceId = '<traceId>';
  return { res, body: JSON.stringify(json, null, 2) };
}

const own = new Set(PLAN.map(([, name]) => name));
const live = new Map();
for (const [prefix, name, input] of PLAN) {
  const item = folder.item.find((i) => i.name.startsWith(prefix));
  if (!item) throw new Error(`request "${prefix}" tidak ada di folder R`);
  if (!live.has(item)) {
    item.response = item.response.filter((r) => !own.has(r.name));
    live.set(item, item.response.length > 0);
  }
  const { res, body } = await call(input);
  if (!name.startsWith(String(res.status))) throw new Error(`${item.name} ${name}: server menjawab ${res.status} ${body}`);
  console.log(res.status, item.name, '|', name);
  if (res.ok && live.get(item)) continue;

  const originalRequest = JSON.parse(JSON.stringify(item.request));
  delete originalRequest.description;
  if (input.body) originalRequest.body = { mode: 'raw', raw: JSON.stringify(input.body, null, 2), options: { raw: { language: 'json' } } };
  if (input.token === 'nasabah') originalRequest.auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{nasabahToken}}', type: 'string' }] };
  if (input.url.includes(ids[1])) originalRequest.url.raw = originalRequest.url.raw.replace('{{announcementId}}', ids[1]);
  item.response.push({
    name, originalRequest, status: res.statusText, code: res.status,
    _postman_previewlanguage: 'json',
    header: body ? [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }] : [], cookie: [], body,
  });
}
server.close();
fs.writeFileSync(file, JSON.stringify(collection, null, 2) + '\n');
process.exit(0);
