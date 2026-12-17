// Contoh respons tambahan untuk "Periksa dokumen dengan AI (nasabah)".
// Body dihasilkan DocumentService.assistDocumentVerification yang sama dengan
// server (repository & AI diganti data tetap). Contoh pertama (run asli) dipertahankan.
// Jalankan dari folder bhap-api (membaca .env, tidak membuka koneksi database):
//   node scripts/postman/add-document-check-examples.mjs <collection.json> .
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [file, apiDir] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(path.join(apiDir, p)).href);
const { default: DocumentService } = await load('src/services/documentService.js');
const { default: Application } = await load('src/models/Application.js');
const { default: User } = await load('src/models/User.js');

const c = JSON.parse(fs.readFileSync(file, 'utf8'));
const all = [];
(function walk(items) { for (const i of items) (i.item ? walk(i.item) : all.push(i)); })(c.item);
const item = all.find((i) => i.name === 'Periksa dokumen dengan AI (nasabah)');
const docs = JSON.parse(all.find((i) => i.name.startsWith('J2 ')).response[0].body).data;
const app = JSON.parse(all.find((i) => i.name.startsWith('I3 ')).response[0].body).data.application;
const docOf = (type) => docs.find((d) => d.docType === type);

const owner = new User({ appUsersId: app.appUsersId, role: 'NASABAH' });
const stranger = new User({ appUsersId: -1, role: 'NASABAH' });

async function run({ docType = 'KTP', fields = {}, confidence = 'high', status = 'DOCUMENT_VERIFICATION', actor = owner }) {
  const doc = docOf(docType);
  const service = new DocumentService({
    applications: { findById: async () => new Application({ ...app, status }) },
    documents: { findById: async () => ({ ...doc, applicationsId: app.applicationsId, fileUrl: 'x', mimeType: doc.mimeType }) },
    users: { findById: async () => ({ appUsersId: app.appUsersId, name: 'Nasabah Postman' }) },
    identities: { save: async () => { throw new Error('nasabah tidak boleh menulis profil'); } },
    fileStorage: { readStream: async () => Readable.from([Buffer.from('x')]) },
    documentExtractionService: { extract: async () => ({ fields, confidence, warnings: [] }) },
  });
  try {
    const data = await service.assistDocumentVerification({ actor, applicationsId: app.applicationsId, documentsId: doc.documentsId });
    return { code: 200, body: { data } };
  } catch (error) {
    const code = { NOT_FOUND: 404, BUSINESS_RULE_VIOLATED: 422 }[error.code];
    if (!code) throw error;
    const err = { code: error.code, message: error.message };
    if (error.details !== undefined) err.details = error.details;
    return { code, body: { error: { ...err, traceId: '<traceId>' } } };
  }
}

const STATUS_TEXT = { 200: 'OK', 404: 'Not Found', 422: 'Unprocessable Entity', 429: 'Too Many Requests' };
function example(name, { code, body }, docType = 'KTP') {
  const source = item.response[0]?.originalRequest ?? (({ description, ...r }) => r)(item.request);
  const originalRequest = JSON.parse(JSON.stringify(source));
  const varName = `{{doc${docType}Id}}`;
  originalRequest.url.raw = originalRequest.url.raw.replace('{{docKTPId}}', varName);
  originalRequest.url.path = originalRequest.url.path.map((p) => (p === '{{docKTPId}}' ? varName : p));
  return {
    name, originalRequest, status: STATUS_TEXT[code], code, _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }], cookie: [],
    body: JSON.stringify(body, null, 2),
  };
}

// Contoh run asli (bila ada) dipertahankan; contoh lain dibuat ulang.
item.response = item.response.filter((r) => /run asli/.test(r.name) || (item.response.indexOf(r) === 0 && /^200 OK$/.test(r.name)));
for (const r of item.response) if (!/run asli/.test(r.name)) r.name += ' · run asli (berkas uji tidak terbaca)';

const income = Number(app.monthlyIncome);
const cases = [
  ['200 · KTP terbaca dan sesuai (CLEAR)', { fields: { nik: '3171234567890001', name: 'Nasabah Postman', birthDate: app.birthDate } }, 'KTP'],
  ['200 · Slip gaji berbeda dengan form (MISMATCH)', { docType: 'SLIP_GAJI', fields: { isLikelyPayslip: true, monthlyIncome: Math.round(income * 0.6) } }, 'SLIP_GAJI'],
  ['200 · Bukan slip gaji (WRONG_DOCUMENT)', { docType: 'SLIP_GAJI', fields: { isLikelyPayslip: false } }, 'SLIP_GAJI'],
  ['404 NOT_FOUND (pengajuan milik nasabah lain)', { actor: stranger }, 'KTP'],
  ['422 · Rekening koran belum didukung', { docType: 'REKENING_KORAN' }, 'REKENING_KORAN'],
  ['422 · Pengajuan sudah tidak menerima unggahan', { status: 'UNDER_REVIEW' }, 'KTP'],
];
for (const [name, input, docType] of cases) item.response.push(example(name, await run(input), docType));
item.response.push(example('429 RATE_LIMITED (lebih dari 10 per 10 menit)', {
  code: 429,
  body: { error: { code: 'RATE_LIMITED', message: 'Pemeriksaan dokumen sudah terlalu sering. Coba lagi dalam beberapa menit.', traceId: '<traceId>' } },
}));

fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
for (const r of item.response) {
  const b = JSON.parse(r.body);
  console.log(r.code, r.name, '|', b.data?.result ?? b.error?.code, '|', b.data?.checks?.map((x) => x.status).join(',') ?? b.error?.message);
}
