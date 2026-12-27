import test from 'node:test';
import assert from 'node:assert/strict';

import '../helpers/env.js';
import { createApp } from '../../src/app.js';
import { buildContainer } from '../../src/container.js';
import User from '../../src/models/User.js';

/**
 * Akses per role untuk alur pemutus dan Administrasi Kredit (dokumen 35 §2,
 * §12) lewat aplikasi Express sungguhan. Service diganti tiruan: yang diuji
 * route, authenticate, authorize, dan validate.
 */
async function startApp(t) {
  const container = await buildContainer();
  const users = Object.fromEntries(
    ['NASABAH', 'STAFF', 'APPROVER', 'CREDIT_ADMIN', 'ADMIN'].map((role, index) => [
      role,
      new User({ appUsersId: index + 1, role, isActive: true, branchesId: role === 'NASABAH' || role === 'ADMIN' ? null : 1 }),
    ])
  );
  container.integrations.tokenService.verifyAccessToken = (token) => ({ sub: token });
  container.repositories.users.findById = async (id) => users[id] ?? null;

  const calls = [];
  const record = (name) => async ({ actor }) => {
    calls.push(`${name}:${actor.role}`);
    return { ok: true };
  };
  const { decisionService, akadService, applicationService } = container.services;
  decisionService.decideApplication = record('L1');
  decisionService.decideAsApprover = record('L3');
  akadService.scheduleAkad = record('R1');
  akadService.rescheduleAkad = record('R2');
  akadService.completeAkad = record('R2c');
  akadService.getAkad = record('R3');
  akadService.downloadCreditLetter = async ({ actor }) => {
    calls.push(`R4:${actor.role}`);
    const { Readable } = await import('node:stream');
    return { stream: Readable.from([Buffer.from('%PDF-1.3')]), mimeType: 'application/pdf', fileName: 'SPK-1-v1.pdf' };
  };
  applicationService.searchApplications = async ({ actor }) => {
    calls.push(`I2:${actor.role}`);
    return { items: [], total: 0 };
  };

  const server = createApp(container).listen(0);
  t.after(() => server.close());
  const host = `http://127.0.0.1:${server.address().port}/api/v1`;
  const call = (method, path, role, body) =>
    fetch(host + path, {
      method,
      headers: { authorization: `Bearer ${role}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { call, calls };
}

const ROLES = ['NASABAH', 'STAFF', 'APPROVER', 'CREDIT_ADMIN', 'ADMIN'];
const R1_BODY = { scheduledAt: '2026-12-14T10:00:00+07:00', branchesId: 1, notaryName: 'Notaris A', notes: 'Bawa KTP asli' };

async function allowedRoles(call, method, path, body) {
  const allowed = [];
  for (const role of ROLES) {
    const response = await call(method, path, role, body);
    if (response.status === 403) {
      assert.equal((await response.json()).error.code, 'ROLE_FORBIDDEN');
    } else {
      assert.ok(response.status < 300, `${method} ${path} ${role}: ${response.status}`);
      await response.arrayBuffer();
      allowed.push(role);
    }
  }
  return allowed;
}

test('role per endpoint: L1 analis, L3 pemutus, R1/R2 Administrasi Kredit, R3 semua, R4 tanpa ADMIN', async (t) => {
  const { call } = await startApp(t);
  assert.deepEqual(await allowedRoles(call, 'POST', '/applications/1/decision', { action: 'REJECT', notes: 'Tidak memenuhi' }), ['STAFF']);
  assert.deepEqual(await allowedRoles(call, 'POST', '/applications/1/approval', { action: 'APPROVE' }), ['APPROVER']);
  assert.deepEqual(await allowedRoles(call, 'POST', '/applications/1/akad', R1_BODY), ['CREDIT_ADMIN']);
  assert.deepEqual(await allowedRoles(call, 'PATCH', '/applications/1/akad', { action: 'COMPLETE' }), ['CREDIT_ADMIN']);
  assert.deepEqual(await allowedRoles(call, 'GET', '/applications/1/akad'), ROLES);
  assert.deepEqual(await allowedRoles(call, 'GET', '/applications/1/credit-letter'), ['NASABAH', 'STAFF', 'APPROVER', 'CREDIT_ADMIN']);
  assert.deepEqual(await allowedRoles(call, 'GET', '/applications'), ROLES);
});

test('R4: PDF inline, tidak disimpan cache', async (t) => {
  const { call } = await startApp(t);
  const response = await call('GET', '/applications/1/credit-letter', 'NASABAH');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(response.headers.get('content-disposition'), 'inline; filename="SPK-1-v1.pdf"');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(Buffer.from(await response.arrayBuffer()).toString('latin1'), '%PDF-1.3');
});

test('validasi body: 400 sebelum service dipanggil', async (t) => {
  const { call, calls } = await startApp(t);
  const cases = [
    ['POST', '/applications/1/decision', 'STAFF', { action: 'APPROVE' }],
    ['POST', '/applications/1/approval', 'APPROVER', { action: 'REQUEST_REVISION', notes: 'cek' }],
    ['POST', '/applications/1/approval', 'APPROVER', { action: 'REJECT' }],
    ['POST', '/applications/1/akad', 'CREDIT_ADMIN', { ...R1_BODY, scheduledAt: '2026-12-14T10:00:00' }],
    ['PATCH', '/applications/1/akad', 'CREDIT_ADMIN', { action: 'RESCHEDULE', ...R1_BODY }],
  ];
  for (const [method, path, role, body] of cases) {
    const response = await call(method, path, role, body);
    assert.equal(response.status, 400, `${method} ${path} ${JSON.stringify(body)}`);
    assert.equal((await response.json()).error.code, 'VALIDATION_FAILED');
  }
  assert.deepEqual(calls, []);

  assert.equal((await call('PATCH', '/applications/1/akad', 'CREDIT_ADMIN', { action: 'RESCHEDULE', reason: 'Nasabah sakit', ...R1_BODY })).status, 200);
  assert.deepEqual(calls, ['R2:CREDIT_ADMIN']);
});
