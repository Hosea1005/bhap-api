import test from 'node:test';
import assert from 'node:assert/strict';

import PropertyService from '../../src/services/propertyService.js';
import RateService from '../../src/services/rateService.js';
import User from '../../src/models/User.js';
import { authenticateWhen } from '../../src/middlewares/auth.js';
import { presentDocument } from '../../src/presenters/document.js';

const user = (role) => new User({ appUsersId: 1, name: 'x', email: 'x@y.z', role });

async function statusSeen(actor, status) {
  let seen;
  const service = new PropertyService({
    properties: { search: async (f) => ((seen = f.status), { items: [], total: 0 }) },
  });
  await service.searchProperties({ status, actor, page: {} });
  return seen;
}

test('status ALL, SOLD, dan INACTIVE hanya berlaku untuk ADMIN', async () => {
  for (const status of ['ALL', 'SOLD', 'INACTIVE']) {
    assert.equal(await statusSeen(undefined, status), undefined);
    assert.equal(await statusSeen(user('STAFF'), status), undefined);
    assert.equal(await statusSeen(user('ADMIN'), status), status);
  }
  assert.equal(await statusSeen(undefined, 'AVAILABLE'), 'AVAILABLE');
});

test('includeInactive pada produk bunga hanya berlaku untuk ADMIN', async () => {
  const seen = [];
  const service = new RateService({ rates: { list: async (f) => seen.push(f.includeInactive) } });
  await service.listRates({ includeInactive: true });
  await service.listRates({ includeInactive: true, actor: user('NASABAH') });
  await service.listRates({ includeInactive: true, actor: user('ADMIN') });
  assert.deepEqual(seen, [false, false, true]);
});

test('token hanya diperiksa bila parameter khusus diminta dan header dikirim', () => {
  const calls = [];
  const middleware = authenticateWhen(
    () => calls.push('auth'),
    (query) => query.status === 'ALL'
  );
  const run = (headers, query) => middleware({ headers, query }, {}, () => calls.push('next'));
  run({}, { status: 'ALL' });
  run({ authorization: 'Bearer ' }, {});
  run({ authorization: 'Bearer abc' }, { status: 'ALL' });
  assert.deepEqual(calls, ['next', 'next', 'auth']);
});

test('response dokumen tidak membawa fileUrl', () => {
  assert.deepEqual(presentDocument({ documentsId: 1, fileUrl: 'app-1-KTP.jpg' }), { documentsId: 1 });
});

test('G2: produk bunga per id; tidak ada = 404', async () => {
  const service = new RateService({ rates: { findById: async (id) => (id === 1 ? { ratesId: 1 } : null) } });
  assert.deepEqual(await service.getRate({ id: 1 }), { ratesId: 1 });
  await assert.rejects(service.getRate({ id: 404 }), { code: 'NOT_FOUND' });
});
