// Contoh respons logo developer (E4-E6) dan penolakan isi file
// (422 FILE_CONTENT_INVALID) untuk E4, F7, dan J1.
// Dihasilkan dari aplikasi Express yang sama dengan server; token, repository,
// penyimpanan, dan hasil AI diganti data tetap. Tidak membuka koneksi database.
// Contoh sukses hanya ditambahkan bila belum ada hasil run asli.
//   node scripts/postman/add-upload-examples.mjs <collection.json> .
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

import { samplePng } from './sample-files.mjs';

// Tidak mengirim log ke Loki; dotenv tidak menimpa variabel yang sudah ada.
process.env.LOKI_HOST = '';
process.env.LOG_LEVEL = 'fatal';

const [file, apiDir] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(path.join(apiDir, p)).href);
const { createApp } = await load('src/app.js');
const { buildContainer } = await load('src/container.js');
const { default: User } = await load('src/models/User.js');

const collection = JSON.parse(fs.readFileSync(file, 'utf8'));
const items = collection.item.flatMap((folder) => folder.item ?? []);

const container = await buildContainer();
const users = {
  admin: new User({ appUsersId: 1, role: 'ADMIN', isActive: true }),
  nasabah: new User({ appUsersId: 7, role: 'NASABAH', isActive: true }),
};
container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
container.repositories.users.findById = async (id) => users[id] ?? null;

const developer = {
  developersId: 184, name: 'Developer Uji 1797480002775', contactPerson: 'Budi Santoso', phone: '0215559999',
  email: 'dev1797480002775@example.com', address: 'Jl. Raya Bekasi No. 10', pksValidUntil: null,
  description: 'Pengembang perumahan contoh untuk pengujian Postman.', logoKey: null, propertyCount: 0,
  isActive: true, createdAt: '2026-12-17T04:00:02.792Z', updatedAt: '2026-12-17T04:00:02.814Z',
};
const LOGO = samplePng(256, 256);
const { developerService, documentService } = container.services;
developerService.developers = {
  findById: async () => ({ ...developer }),
  update: async (_id, values) => ({ ...Object.assign(developer, values) }),
};
developerService.fileStorage = {
  save: async () => ({ storageKey: 'developer-184-contoh.png', size: LOGO.length }),
  readStream: async () => Readable.from([LOGO]),
  remove: async () => {},
};

let detected = null;
Object.assign(documentService, {
  checkUploadContent: true,
  applications: { findById: async () => ({ status: 'SUBMITTED', isOwnedBy: () => true }) },
  parameters: { get: async () => ({ maxFileSizeBytes: 5 * 1024 * 1024 }) },
  documentExtractionService: { classify: async () => detected },
  // Contoh J1 di sini selalu ditolak sebelum disimpan.
  fileStorage: { save: async () => { throw new Error('dokumen tidak boleh tersimpan'); } },
});

const server = createApp(container).listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const cut = (png) => png.subarray(0, -20);
const photo = samplePng(400, 400);
const small = (side) => samplePng(side, side);

const LOGO_PATH = '/developers/184/logo';
const DOC = { method: 'POST', url: '/applications/144/documents', token: 'nasabah' };
const F7 = { method: 'POST', url: '/properties/364/images', token: 'admin' };
const E4 = { method: 'POST', url: LOGO_PATH, token: 'admin' };
const PLAN = [
  ['E4 ·', [
    ['200 · Logo tersimpan', { ...E4, file: LOGO }],
    ['415 · Bukan JPG/PNG', { ...E4, file: Buffer.from('bukan gambar') }],
    ['422 · File rusak', { ...E4, file: cut(LOGO) }],
    ['422 · Resolusi terlalu kecil', { ...E4, file: small(32) }],
  ]],
  ['E6 ·', [['200 · Berkas logo', { method: 'GET', url: `${LOGO_PATH}/file` }]]],
  ['E5 ·', [['204 · Logo dihapus', { method: 'DELETE', url: LOGO_PATH, token: 'admin' }]]],
  ['E6 ·', [['404 · Belum ada logo', { method: 'GET', url: `${LOGO_PATH}/file` }]]],
  ['F7 ·', [
    ['422 · File rusak', { ...F7, file: cut(photo) }],
    ['422 · Resolusi terlalu kecil', { ...F7, file: small(120) }],
  ]],
  ['J1 · Unggah KTP', [
    ['422 · File rusak', { ...DOC, docType: 'KTP', file: cut(photo) }],
    ['422 · Resolusi terlalu kecil', { ...DOC, docType: 'KTP', file: small(120) }],
    ['422 · Isi tidak terbaca', { ...DOC, docType: 'KTP', file: photo, ai: 'UNREADABLE' }],
    ['422 · Bukan KTP', { ...DOC, docType: 'KTP', file: photo, ai: 'NPWP' }],
  ]],
];

async function call({ method, url, token, docType, file: content, ai }) {
  detected = ai ? { detectedType: ai, confidence: 'high' } : null;
  const form = new FormData();
  if (docType) form.append('docType', docType);
  if (content) form.append('file', new Blob([content]), 'contoh.png');
  const res = await fetch(base + url, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(content && { body: form }),
  });
  const type = res.headers.get('content-type') ?? '';
  const buf = Buffer.from(await res.arrayBuffer());
  if (!type.includes('json')) return { res, type, body: buf.length ? `(berkas ${type}, ${buf.length} byte)` : '' };
  const json = JSON.parse(buf.toString('utf8'));
  if (json.error?.traceId) json.error.traceId = '<traceId>';
  return { res, type, body: JSON.stringify(json, null, 2) };
}

const ownNames = (prefix) => PLAN.filter(([p]) => p === prefix).flatMap(([, cases]) => cases.map(([name]) => name));
const live = new Map();
for (const [prefix, cases] of PLAN) {
  const item = items.find((i) => i.name.startsWith(prefix));
  if (!item) throw new Error(`request "${prefix}" tidak ada di collection`);
  if (!live.has(prefix)) {
    item.response = item.response.filter((r) => !ownNames(prefix).includes(r.name));
    live.set(prefix, item.response.length > 0);
  }
  for (const [name, input] of cases) {
    const { res, type, body } = await call(input);
    if (!name.startsWith(String(res.status))) throw new Error(`${prefix} ${name}: server menjawab ${res.status} ${body}`);
    console.log(res.status, item.name, '|', name);
    if (res.ok && live.get(prefix)) continue;
    const originalRequest = JSON.parse(JSON.stringify(item.request));
    delete originalRequest.description;
    for (const f of originalRequest.body?.formdata ?? []) if (f.type === 'file') { delete f.value; f.src = []; }
    item.response.push({
      name, originalRequest, status: res.statusText, code: res.status,
      _postman_previewlanguage: type.includes('json') ? 'json' : 'text',
      header: type ? [{ key: 'Content-Type', value: type }] : [], cookie: [], body,
    });
  }
}
server.close();
fs.writeFileSync(file, JSON.stringify(collection, null, 2) + '\n');
process.exit(0);
