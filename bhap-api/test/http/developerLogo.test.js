import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import User from '../../src/models/User.js';
import { samplePng } from '../../scripts/postman/sample-files.mjs';

const LOGO = samplePng(128, 64);

/** Repository dan penyimpanan diganti memori; route, auth, service asli. */
async function startApp(t) {
  const container = await buildContainer();
  const users = {
    admin: new User({ appUsersId: 1, role: 'ADMIN', isActive: true }),
    nasabah: new User({ appUsersId: 7, role: 'NASABAH', isActive: true }),
  };
  container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
  container.repositories.users.findById = async (id) => users[id] ?? null;

  const row = { developersId: 3, name: 'Asri Land', description: 'Pengembang contoh.', logoKey: null, propertyCount: 2 };
  const files = new Map();
  const { developerService } = container.services;
  Object.assign(developerService, {
    developers: {
      findById: async (id) => (Number(id) === 3 ? { ...row } : null),
      listPublic: async () => [{ ...row }],
      update: async (_id, values) => ({ ...Object.assign(row, values) }),
    },
    fileStorage: {
      save: async (buffer, { extension }) => {
        const storageKey = `logo-${files.size + Math.random()}${extension}`;
        files.set(storageKey, buffer);
        return { storageKey, size: buffer.length };
      },
      readStream: async (key) => Readable.from([files.get(key)]),
      remove: async (key) => files.delete(key),
    },
  });

  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const host = `http://127.0.0.1:${server.address().port}`;
  const send = (method, token, file) => {
    const form = new FormData();
    if (file) form.append('file', new Blob([file]), 'logo.png');
    return fetch(`${host}/api/v1/developers/3/logo`, {
      method, headers: { authorization: `Bearer ${token}` }, ...(file && { body: form }),
    });
  };
  const listed = async () => (await (await fetch(`${host}/api/v1/developers`)).json()).data[0];
  return { host, send, listed, files };
}

test('logo: unggah, tampil publik, diganti, lalu dihapus', async (t) => {
  const { host, send, listed, files } = await startApp(t);
  assert.equal((await listed()).logoUrl, null);

  const first = await send('POST', 'admin', LOGO);
  assert.equal(first.status, 200);
  const { data } = await first.json();
  assert.match(data.logoUrl, /^\/api\/v1\/developers\/3\/logo\/file\?v=[0-9a-f]{8}$/);
  assert.equal('logoKey' in data, false);

  const item = await listed();
  assert.equal(item.logoUrl, data.logoUrl);
  assert.equal(item.description, 'Pengembang contoh.');
  assert.equal('logoKey' in item, false);

  const file = await fetch(host + data.logoUrl);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), LOGO);

  const second = (await (await send('POST', 'admin', LOGO)).json()).data;
  assert.notEqual(second.logoUrl, data.logoUrl);
  assert.equal(files.size, 1, 'logo lama dihapus');

  assert.equal((await send('DELETE', 'admin')).status, 204);
  assert.equal(files.size, 0);
  assert.equal((await fetch(host + second.logoUrl)).status, 404);
});

test('logo: hanya ADMIN, dan gambar terlalu kecil ditolak', async (t) => {
  const { send, files } = await startApp(t);
  assert.equal((await send('POST', 'nasabah', LOGO)).status, 403);
  const small = await send('POST', 'admin', samplePng(63, 200));
  assert.equal(small.status, 422);
  assert.equal((await small.json()).error.details.reason, 'IMAGE_TOO_SMALL');
  assert.equal(files.size, 0);
});
