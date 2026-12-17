import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import User from '../../src/models/User.js';

/**
 * Aturan akses endpoint AI lewat aplikasi Express sungguhan (route, auth,
 * authorize, rate limiter). Token & pengguna & service diganti tiruan:
 * tidak ada database, model AI, atau kunci JWT asli.
 */
async function startApp(t) {
  const container = await buildContainer();
  const users = {
    'nasabah-7': new User({ appUsersId: 7, role: 'NASABAH', isActive: true }),
    'nasabah-8': new User({ appUsersId: 8, role: 'NASABAH', isActive: true }),
    'staff-2': new User({ appUsersId: 2, role: 'STAFF', isActive: true }),
    'admin-1': new User({ appUsersId: 1, role: 'ADMIN', isActive: true }),
  };
  container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
  container.repositories.users.findById = async (id) => users[id] ?? null;

  const calls = [];
  const { documentService, scoringService } = container.services;
  documentService.assistDocumentVerification = async ({ actor }) => {
    calls.push(actor.role);
    return { role: actor.role };
  };
  scoringService.explainCreditScore = async () => ({ narrative: 'x' });

  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const host = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = (method, path, token) =>
    fetch(host + path, { method, headers: { authorization: `Bearer ${token}` } });
  return { call, calls };
}

const ASSIST = '/applications/1/documents/5/assist';

test('assist: NASABAH dibatasi 10 panggilan per 10 menit per akun, STAFF tidak', async (t) => {
  const { call } = await startApp(t);

  for (let i = 0; i < 10; i += 1) {
    assert.equal((await call('POST', ASSIST, 'nasabah-7')).status, 200, `panggilan ke-${i + 1}`);
  }
  const limited = await call('POST', ASSIST, 'nasabah-7');
  assert.equal(limited.status, 429);
  const body = await limited.json();
  assert.equal(body.error.code, 'RATE_LIMITED');
  assert.match(body.error.message, /terlalu sering/);

  // Hitungan per akun, bukan per IP: nasabah lain dari IP yang sama tetap boleh.
  assert.equal((await call('POST', ASSIST, 'nasabah-8')).status, 200);

  for (let i = 0; i < 12; i += 1) {
    assert.equal((await call('POST', ASSIST, 'staff-2')).status, 200, `staff ke-${i + 1}`);
  }
});

test('assist: STAFF dan NASABAH boleh, ADMIN ditolak', async (t) => {
  const { call, calls } = await startApp(t);
  assert.equal((await call('POST', ASSIST, 'staff-2')).status, 200);
  assert.equal((await call('POST', ASSIST, 'nasabah-7')).status, 200);
  const admin = await call('POST', ASSIST, 'admin-1');
  assert.equal(admin.status, 403);
  assert.equal((await admin.json()).error.code, 'ROLE_FORBIDDEN');
  assert.deepEqual(calls, ['STAFF', 'NASABAH']);
});

test('score/explain: STAFF dan ADMIN saja, NASABAH ditolak', async (t) => {
  const { call } = await startApp(t);
  assert.equal((await call('GET', '/applications/1/score/explain', 'staff-2')).status, 200);
  assert.equal((await call('GET', '/applications/1/score/explain', 'admin-1')).status, 200);
  const nasabah = await call('GET', '/applications/1/score/explain', 'nasabah-7');
  assert.equal(nasabah.status, 403);
  assert.equal((await nasabah.json()).error.code, 'ROLE_FORBIDDEN');
});
