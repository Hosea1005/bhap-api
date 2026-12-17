// Menjalankan Postman collection dari atas ke bawah (meniru Collection Runner)
// lalu menyimpan setiap respons sebagai contoh (item.response) di file yang sama.
// Pemakaian: node scripts/postman/run-collection.mjs <collection.json>
import fs from 'node:fs';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

const file = process.argv[2];
const collection = JSON.parse(fs.readFileSync(file, 'utf8'));
const vars = Object.fromEntries(collection.variable.map((v) => [v.key, v.value ?? '']));
const initialVars = { ...vars };

// Berkas uji kecil yang valid (PNG 1x1 dan PDF satu halaman).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'
);

const sub = (s) => (typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '') : s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastStrictAuth = 0;

// Subset chai yang dipakai collection: to.eql, to.equal, to.include.keys, to.be.an.
function expect(actual) {
  const fail = (m) => { throw new Error(m); };
  const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
  const api = {
    eql: (x) => { assert.deepStrictEqual(actual, x); },
    equal: (x) => { if (actual !== x) fail(`${JSON.stringify(actual)} !== ${JSON.stringify(x)}`); },
    include: { keys: (...k) => { const miss = k.flat().filter((x) => !(x in Object(actual))); if (miss.length) fail('kunci tidak ada: ' + miss.join(', ')); } },
    be: { an: (t) => { if (typeOf(actual) !== t) fail(`tipe ${typeOf(actual)}, diharapkan ${t}`); } },
  };
  api.be.a = api.be.an;
  return { to: api };
}

function makePm(response, results) {
  return {
    collectionVariables: {
      set: (k, v) => { vars[k] = v === undefined || v === null ? '' : String(v); },
      get: (k) => vars[k],
      unset: (k) => { vars[k] = ''; },
    },
    response: response && {
      code: response.code,
      text: () => response.text,
      json: () => JSON.parse(response.text),
      to: { have: { status: (c) => { if (response.code !== c) throw new Error(`HTTP ${response.code}, diharapkan ${c}`); } } },
    },
    expect,
    test: (name, fn) => {
      try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: e.message }); }
    },
  };
}
const runScript = (item, listen, pm) => {
  const ev = (item.event ?? []).find((e) => e.listen === listen);
  if (ev) new Function('pm', ev.script.exec.join('\n'))(pm);
};

function buildBody(req) {
  if (!req.body) return { headers: {} };
  if (req.body.mode === 'raw') return { body: sub(req.body.raw), headers: { 'content-type': 'application/json' } };
  const form = new FormData();
  const docType = req.body.formdata.find((f) => f.key === 'docType')?.value;
  for (const f of req.body.formdata) {
    if (f.disabled) continue;
    if (f.type === 'file') {
      const isPng = !docType || docType === 'KTP';
      const name = isPng ? 'contoh.png' : 'contoh.pdf';
      form.append(f.key, new Blob([isPng ? PNG : PDF], { type: isPng ? 'image/png' : 'application/pdf' }), name);
    } else {
      form.append(f.key, sub(f.value));
    }
  }
  return { body: form, headers: {} };
}

const summary = [];
async function runItem(item, folderName) {
  const req = item.request;
  const results = [];
  runScript(item, 'prerequest', makePm(null, results));

  const url = sub(req.url.raw);
  if (/\/auth\/(login|register)$/.test(url)) {
    const wait = lastStrictAuth + 7000 - Date.now();
    if (wait > 0) await sleep(wait);
    lastStrictAuth = Date.now();
  }
  const { body, headers } = buildBody(req);
  if (req.auth?.type === 'bearer') {
    const token = sub(req.auth.bearer.find((b) => b.key === 'token').value);
    if (token) headers.authorization = 'Bearer ' + token;
  }
  const started = Date.now();
  const res = await fetch(url, { method: req.method, headers, body });
  const elapsed = Date.now() - started;
  const contentType = res.headers.get('content-type') ?? '';
  const buf = Buffer.from(await res.arrayBuffer());
  const isText = !buf.length || /json|text/.test(contentType);
  const text = isText ? buf.toString('utf8') : '';
  const response = { code: res.status, text };
  runScript(item, 'test', makePm(response, results));

  let exampleBody = text;
  let language = 'json';
  if (!isText) {
    exampleBody = `(berkas ${contentType}, ${buf.length} byte)`;
    language = 'text';
  } else {
    try { exampleBody = JSON.stringify(JSON.parse(text), null, 2); } catch { language = text ? 'text' : 'json'; }
  }
  const originalRequest = JSON.parse(JSON.stringify(req));
  delete originalRequest.description;
  if (originalRequest.body?.mode === 'formdata') {
    for (const f of originalRequest.body.formdata) if (f.type === 'file') { delete f.value; f.src = []; }
  }
  const header = [];
  if (contentType) header.push({ key: 'Content-Type', value: contentType });
  for (const key of ['content-disposition', 'location']) {
    const v = res.headers.get(key);
    if (v) header.push({ key, value: v });
  }
  item.response = [{
    name: `${res.status} ${res.statusText}`.trim(),
    originalRequest,
    status: res.statusText,
    code: res.status,
    _postman_previewlanguage: language,
    header,
    cookie: [],
    body: exampleBody,
  }];

  const failed = results.filter((r) => !r.ok);
  summary.push({
    folder: folderName,
    request: item.name,
    http: res.status,
    ms: elapsed,
    test: results.length ? (failed.length ? 'GAGAL' : 'OK') : '-',
    info: failed.length ? failed.map((f) => f.error).join('; ') : (res.status >= 400 ? (JSON.parse(text || '{}').error?.code ?? '') : ''),
  });
}

async function walk(items, folderName) {
  for (const it of items) {
    if (it.item) await walk(it.item, it.name);
    else await runItem(it, folderName);
  }
}

await walk(collection.item, '');
// Variabel hasil run (token, ID) tidak disimpan ke file.
collection.variable = collection.variable.map((v) => ({ ...v, value: initialVars[v.key] }));
fs.writeFileSync(file, JSON.stringify(collection, null, 2) + '\n');
console.table(summary.map(({ folder, ...r }) => r));
const bad = summary.filter((r) => r.test === 'GAGAL');
console.log(`total ${summary.length}, tes gagal ${bad.length}, tanpa tes ${summary.filter((r) => r.test === '-').length}`);
// Ringkasan (id hasil run) ke folder temp, bukan ke repo.
fs.writeFileSync(path.join(os.tmpdir(), 'bhap-postman-run-summary.json'), JSON.stringify({ summary, vars: { applicationId: vars.applicationId, applicantEmail: vars.applicantEmail, newUserId: vars.newUserId, newBranchId: vars.newBranchId, newDeveloperId: vars.newDeveloperId, newPropertyId: vars.newPropertyId, newRateId: vars.newRateId } }, null, 2));
