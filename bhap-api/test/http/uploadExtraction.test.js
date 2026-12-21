import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import User from '../../src/models/User.js';
import { sampleJpeg } from '../../scripts/postman/sample-files.mjs';

/**
 * POST /documents/extract lewat aplikasi Express sungguhan. Token, pengguna,
 * model AI, dan penyimpanan diganti tiruan; penyimpanan dipantau supaya
 * terbukti berkas tidak pernah disimpan.
 */
const JPEG = sampleJpeg();

async function startApp(t, { ai = true } = {}) {
  const container = await buildContainer();
  const users = {
    'nasabah-7': new User({ appUsersId: 7, role: 'NASABAH', isActive: true }),
    'staff-2': new User({ appUsersId: 2, role: 'STAFF', isActive: true }),
  };
  container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
  container.repositories.users.findById = async (id) => users[id] ?? null;

  const { documentService } = container.services;
  const seen = [];
  const storageWrites = [];
  documentService.documentExtractionService = ai
    ? {
        extract: async (file) => {
          seen.push(file);
          return { fields: { nik: '3171234567890001', name: 'Budi Santoso', extra: 'x' }, confidence: 'high', warnings: [] };
        },
      }
    : null;
  for (const method of ['save', 'write', 'put', 'upload']) {
    documentService.fileStorage[method] = async () => storageWrites.push(method);
  }

  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/api/v1/documents/extract`;
  const send = (token, { docType = 'KTP', file = JPEG } = {}) => {
    const form = new FormData();
    if (docType) form.append('docType', docType);
    if (file) form.append('file', new Blob([file]), 'ktp.jpg');
    return fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  };
  return { send, seen, storageWrites };
}

test('NASABAH: hasil ekstraksi dikembalikan dan berkas tidak disimpan', async (t) => {
  const { send, seen, storageWrites } = await startApp(t);
  const res = await send('nasabah-7');
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.docType, 'KTP');
  assert.equal(data.readable, true);
  assert.equal(data.fileStored, false);
  assert.equal(data.fields.nik, '3171234567890001');
  assert.equal('extra' in data.fields, false);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].mimeType, 'image/jpeg');
  assert.equal(seen[0].docType, 'KTP');
  assert.deepEqual(storageWrites, []);
});

test('STAFF ditolak 403', async (t) => {
  const { send, seen } = await startApp(t);
  const res = await send('staff-2');
  assert.equal(res.status, 403);
  assert.equal(seen.length, 0);
});

test('REKENING_KORAN dan berkas kosong ditolak sebelum memanggil AI', async (t) => {
  const { send, seen } = await startApp(t);
  const rk = await send('nasabah-7', { docType: 'REKENING_KORAN' });
  assert.equal(rk.status, 400);
  assert.equal((await rk.json()).error.code, 'VALIDATION_FAILED');
  const noFile = await send('nasabah-7', { file: null });
  assert.equal(noFile.status, 400);
  const txt = await send('nasabah-7', { file: Buffer.from('bukan gambar') });
  assert.equal(txt.status, 415);
  assert.equal(seen.length, 0);
});

test('AI belum dikonfigurasi -> 503', async (t) => {
  const { send } = await startApp(t, { ai: false });
  const res = await send('nasabah-7');
  assert.equal(res.status, 503);
});
