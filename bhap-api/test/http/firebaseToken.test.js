import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import User from '../../src/models/User.js';
import FirebaseSessionService from '../../src/services/firebaseSessionService.js';

async function startApp(t, { configured = true } = {}) {
  const container = await buildContainer();
  const users = {
    nasabah: new User({ appUsersId: 7, role: 'NASABAH', isActive: true }),
    staff: new User({ appUsersId: 2, role: 'STAFF', isActive: true }),
    admin: new User({ appUsersId: 1, role: 'ADMIN', isActive: true }),
  };
  container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
  container.repositories.users.findById = async (id) => users[id] ?? null;

  const signed = [];
  // Controller memegang referensi service saat dirakit, jadi ganti isinya, bukan objeknya.
  const replacement = new FirebaseSessionService({
    signer: configured ? { sign: (input) => { signed.push(input); return 'custom.jwt.token'; } } : null,
    uidPrefix: 'test',
  });
  container.services.firebaseSessionService.createCustomToken =
    replacement.createCustomToken.bind(replacement);

  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = async (token) => {
    const res = await fetch(`${base}/firebase/token`, {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    return { status: res.status, json: await res.json() };
  };
  return { call, signed };
}

test('nasabah mendapat custom token untuk akunnya sendiri', async (t) => {
  const { call, signed } = await startApp(t);
  const res = await call('nasabah');
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.data, { token: 'custom.jwt.token', uid: 'test_7' });
  assert.deepEqual(signed, [{ uid: 'test_7', claims: { bhapUserId: '7' } }]);
});

test('tanpa token 401, petugas dan admin 403', async (t) => {
  const { call, signed } = await startApp(t);
  assert.equal((await call()).status, 401);
  for (const role of ['staff', 'admin']) {
    const res = await call(role);
    assert.equal(res.status, 403, role);
    assert.equal(res.json.error.code, 'ROLE_FORBIDDEN');
  }
  assert.deepEqual(signed, []);
});

test('Firebase belum dikonfigurasi: 503 SERVICE_UNAVAILABLE', async (t) => {
  const { call } = await startApp(t, { configured: false });
  const res = await call('nasabah');
  assert.equal(res.status, 503);
  assert.equal(res.json.error.code, 'SERVICE_UNAVAILABLE');
});
