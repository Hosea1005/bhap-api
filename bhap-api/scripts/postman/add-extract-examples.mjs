// Contoh respons tambahan untuk "J0 · OCR saat unggah (nasabah)".
// Dihasilkan dari aplikasi Express yang sama dengan server (route, validasi,
// service), dengan token, pengguna, dan model AI diganti data tetap, karena
// berkas uji Postman tidak bisa dibaca AI dan dokumen asli tidak boleh dipakai.
// Contoh pertama (run asli lewat gateway) dipertahankan.
// Jalankan dari folder bhap-api (membaca .env, tidak membuka koneksi database):
//   node scripts/postman/add-extract-examples.mjs <collection.json> .
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { sampleJpeg } from './sample-files.mjs';

// Server tiruan ini tidak boleh mengirim log ke Loki atau memenuhi terminal.
// dotenv tidak menimpa variabel yang sudah ada, jadi diset sebelum import.
process.env.LOKI_HOST = '';
process.env.LOG_LEVEL = 'fatal';

const [file, apiDir] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(path.join(apiDir, p)).href);
const { createApp } = await load('src/app.js');
const { buildContainer } = await load('src/container.js');
const { default: User } = await load('src/models/User.js');

const NAME = 'J0 · OCR saat unggah (nasabah)';
const c = JSON.parse(fs.readFileSync(file, 'utf8'));
const all = [];
(function walk(items) { for (const i of items) (i.item ? walk(i.item) : all.push(i)); })(c.item);
const item = all.find((i) => i.name === NAME);
if (!item) throw new Error(`request "${NAME}" tidak ada di collection`);

// Data contoh fiktif (bukan milik orang sungguhan).
const SAMPLE = {
  KTP: {
    fields: {
      nik: '3171234567890001', name: 'NASABAH POSTMAN', placeOfBirth: 'JAKARTA', birthDate: '1995-03-12',
      gender: 'LAKI-LAKI', bloodType: null, address: 'JL. CONTOH NO. 1', rtRw: '001/002',
      village: 'MENTENG', district: 'MENTENG', religion: 'ISLAM', maritalStatus: 'BELUM KAWIN',
      occupation: 'KARYAWAN SWASTA', nationality: 'WNI', validUntil: 'SEUMUR HIDUP',
    },
    confidence: 'high', warnings: [], detectedType: 'KTP',
  },
  NPWP: { fields: { npwp: '12.345.678.9-012.000', name: 'NASABAH POSTMAN' }, confidence: 'high', warnings: [], detectedType: 'NPWP' },
  SLIP_GAJI: { fields: { isLikelyPayslip: true, name: 'NASABAH POSTMAN', grossIncome: 15000000, monthlyIncome: 13250000 }, confidence: 'medium', warnings: [], detectedType: 'SLIP_GAJI' },
  BUKAN_SLIP: { fields: { isLikelyPayslip: false, name: null, grossIncome: null, monthlyIncome: null }, confidence: 'high', warnings: ['Berkas tampak seperti KTP, bukan slip gaji.'], detectedType: 'KTP' },
  BURAM: { fields: {}, confidence: 'low', warnings: ['Foto terlalu buram, teks tidak terbaca.'], detectedType: 'UNREADABLE' },
};

const container = await buildContainer();
const users = { nasabah: new User({ appUsersId: 7, role: 'NASABAH', isActive: true }), staff: new User({ appUsersId: 2, role: 'STAFF', isActive: true }) };
container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
container.repositories.users.findById = async (id) => users[id] ?? null;
const { documentService } = container.services;
let next = null;
documentService.documentExtractionService = { extract: async () => next };

const server = createApp(container).listen(0);
const url = `http://127.0.0.1:${server.address().port}/api/v1/documents/extract`;
const JPEG = sampleJpeg();

async function call({ token = 'nasabah', docType, sample, body = JPEG, ai = true }) {
  next = sample ? SAMPLE[sample] : null;
  const saved = documentService.documentExtractionService;
  if (!ai) documentService.documentExtractionService = null;
  const form = new FormData();
  if (docType) form.append('docType', docType);
  if (body) form.append('file', new Blob([body]), 'dokumen.jpg');
  const res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  documentService.documentExtractionService = saved;
  const json = await res.json();
  if (json.error?.traceId) json.error.traceId = '<traceId>';
  return { code: res.status, statusText: res.statusText, body: json };
}

const cases = [
  ['200 · KTP terbaca', { docType: 'KTP', sample: 'KTP' }, 'KTP'],
  ['200 · NPWP terbaca', { docType: 'NPWP', sample: 'NPWP' }, 'NPWP'],
  ['200 · Slip gaji terbaca', { docType: 'SLIP_GAJI', sample: 'SLIP_GAJI' }, 'SLIP_GAJI'],
  ['200 · Bukan slip gaji (readable false)', { docType: 'SLIP_GAJI', sample: 'BUKAN_SLIP' }, 'SLIP_GAJI'],
  ['200 · Foto buram (readable false)', { docType: 'KTP', sample: 'BURAM' }, 'KTP'],
  ['400 · Rekening koran belum didukung', { docType: 'REKENING_KORAN' }, 'REKENING_KORAN'],
  ['400 · Berkas belum dipilih', { docType: 'KTP', body: null }, 'KTP'],
  ['415 · Bukan JPG/PNG/PDF', { docType: 'KTP', body: Buffer.from('bukan gambar') }, 'KTP'],
  ['422 · File rusak', { docType: 'KTP', body: sampleJpeg().subarray(0, -2) }, 'KTP'],
  ['422 · Resolusi terlalu kecil', { docType: 'KTP', body: sampleJpeg(120, 80) }, 'KTP'],
  ['403 · Token STAFF', { token: 'staff', docType: 'KTP' }, 'KTP'],
  ['503 · AI belum dikonfigurasi', { docType: 'KTP', ai: false }, 'KTP'],
];

// Contoh pertama = run asli lewat gateway, kalau sudah ada (namanya dari run-collection).
const live = item.response.find((r) => !cases.some(([name]) => name === r.name));
item.response = live ? [live] : [];
const template = live?.originalRequest ?? item.request;
for (const [name, input, docType] of cases) {
  const r = await call(input);
  const originalRequest = JSON.parse(JSON.stringify(template));
  for (const f of originalRequest.body.formdata) if (f.key === 'docType') f.value = docType;
  if (input.token === 'staff') originalRequest.auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{staffToken}}', type: 'string' }] };
  item.response.push({
    name, originalRequest, status: r.statusText, code: r.code, _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }], cookie: [],
    body: JSON.stringify(r.body, null, 2),
  });
  console.log(r.code, name, '|', r.body.data ? `readable=${r.body.data.readable}` : r.body.error?.code);
}
server.close();
fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
process.exit(0);
