// Mengambil contoh respons error ASLI dari server (lewat gateway) setelah
// run-collection.mjs, lalu menimpa contoh hasil kode yang setara:
//   - "Periksa dokumen dengan AI (nasabah)": 404, 422 (rekening koran),
//     422 (status), 429
//   - "Penjelasan skor (AI)": 403 untuk NASABAH
//
// Memakai nasabah baru dari run terakhir (pengajuannya sudah APPROVED, jadi
// pemeriksaan dokumen ditolak sebelum memanggil AI). Login sekali per akun;
// berhenti bila login gagal (tidak mengulang).
//
// Pemakaian: node scripts/postman/capture-live-examples.mjs <collection.json>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const file = process.argv[2];
const c = JSON.parse(fs.readFileSync(file, 'utf8'));
const { vars } = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'bhap-postman-run-summary.json'), 'utf8'));
const v = Object.fromEntries(c.variable.map((x) => [x.key, x.value]));
const base = v.baseUrl;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const all = [];
(function walk(items) { for (const i of items) (i.item ? walk(i.item) : all.push(i)); })(c.item);
const find = (name) => all.find((i) => i.name === name) ?? (() => { throw new Error('tidak ada: ' + name); })();
const docs = JSON.parse(all.find((i) => i.name.startsWith('J2 ')).response[0].body).data;
const docId = (type) => docs.find((d) => d.docType === type).documentsId;

async function login(email) {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: v.password }),
  });
  if (res.status !== 200) {
    console.error('login gagal', res.status);
    process.exit(1);
  }
  return (await res.json()).data.accessToken;
}

async function call(method, url, token) {
  const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${token}` } });
  const body = await res.json();
  if (body.error?.traceId) body.error.traceId = '<traceId>';
  return { code: res.status, statusText: res.statusText, body };
}

const applicant = await login(vars.applicantEmail);
await sleep(7000);
const staff = await login(v.staffEmail);

// Pengajuan milik orang lain: yang pertama di daftar staff yang bukan milik nasabah ini.
const list = await call('GET', '/applications?page=1&pageSize=50', staff);
const other = list.body.data.find((a) => Number(a.applicationsId) !== Number(vars.applicationId));
if (!other) throw new Error('tidak ada pengajuan lain untuk contoh 404');

const appId = vars.applicationId;
const captured = {
  '404 NOT_FOUND (pengajuan milik nasabah lain)':
    await call('POST', `/applications/${other.applicationsId}/documents/${docId('KTP')}/assist`, applicant),
  '422 · Rekening koran belum didukung':
    await call('POST', `/applications/${appId}/documents/${docId('REKENING_KORAN')}/assist`, applicant),
  '422 · Pengajuan sudah tidak menerima unggahan':
    await call('POST', `/applications/${appId}/documents/${docId('KTP')}/assist`, applicant),
};

let limited = null;
for (let i = 0; i < 12 && !limited; i += 1) {
  const r = await call('POST', `/applications/${appId}/documents/${docId('KTP')}/assist`, applicant);
  if (r.code === 429) limited = r;
}
if (!limited) throw new Error('429 tidak muncul setelah 12 panggilan');
captured['429 RATE_LIMITED (lebih dari 10 per 10 menit)'] = limited;

const explain403 = await call('GET', `/applications/${appId}/score/explain`, applicant);

function setExample(item, name, r, { url } = {}) {
  const originalRequest = JSON.parse(JSON.stringify(item.response[0].originalRequest));
  originalRequest.auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{applicantToken}}', type: 'string' }] };
  if (url) originalRequest.url = url;
  const example = {
    name,
    originalRequest,
    status: r.statusText,
    code: r.code,
    _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }],
    cookie: [],
    body: JSON.stringify(r.body, null, 2),
  };
  const at = item.response.findIndex((x) => x.name === name);
  if (at >= 0) item.response[at] = example;
  else item.response.push(example);
  console.log(r.code, name, '|', r.body.error?.code);
}

const check = find('Periksa dokumen dengan AI (nasabah)');
const urlFor = (path) => ({ raw: `{{baseUrl}}${path}`, host: ['{{baseUrl}}'], path: path.slice(1).split('/') });
setExample(check, '404 NOT_FOUND (pengajuan milik nasabah lain)', captured['404 NOT_FOUND (pengajuan milik nasabah lain)'], {
  url: urlFor('/applications/<id-pengajuan-orang-lain>/documents/{{docKTPId}}/assist'),
});
setExample(check, '422 · Rekening koran belum didukung', captured['422 · Rekening koran belum didukung'], {
  url: urlFor('/applications/{{applicationId}}/documents/{{docREKENING_KORANId}}/assist'),
});
setExample(check, '422 · Pengajuan sudah tidak menerima unggahan', captured['422 · Pengajuan sudah tidak menerima unggahan']);
setExample(check, '429 RATE_LIMITED (lebih dari 10 per 10 menit)', limited);
setExample(find('Penjelasan skor (AI)'), '403 ROLE_FORBIDDEN (NASABAH)', explain403);

fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
console.log('ok');
