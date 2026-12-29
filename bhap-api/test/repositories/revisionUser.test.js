import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { AppUser, RevisionRequest } from '../../src/database/models/index.js';
import RevisionRequestRepository from '../../src/repositories/revisionRequestRepository.js';
import UserRepository from '../../src/repositories/userRepository.js';
import pii from '../../src/database/pii.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

const revisions = new RevisionRequestRepository();

test('permintaan revisi: satu baris per dokumen, alasan dipotong 500', async () => {
  const { create } = stubModel(RevisionRequest, { create: {} });
  await revisions.createMany(12, [{ docType: 'KTP', reason: 'x'.repeat(700) }, { docType: 'NPWP', reason: 42 }], 2, TX);
  assert.equal(create.mock.callCount(), 2);
  assert.equal(args(create)[0].reason.length, 500);
  assert.deepEqual(args(create, 1)[0], { applicationsId: 12, docType: 'NPWP', reason: '42', requestedBy: 2 });
  assert.equal(args(create)[1].transaction, TX.transaction);
});

test('permintaan revisi: daftar yang masih terbuka dan tandai selesai', async () => {
  const at = new Date('2026-12-29T00:00:00Z');
  const { findAll, update } = stubModel(RevisionRequest, { findAll: [{ docType: 'KTP', reason: 'Buram', requestedAt: at }], update: [1] });
  assert.deepEqual(await revisions.listOpen(12, TX), [{ docType: 'KTP', reason: 'Buram', requestedAt: at.toISOString() }]);
  assert.deepEqual(args(findAll)[0].where, { applicationsId: 12, resolvedAt: null });
  await revisions.resolveAll(12, TX);
  assert.equal(literalText(args(update)[0].resolvedAt), 'SYSTIMESTAMP');
  assert.deepEqual(args(update)[1].where, { applicationsId: 12, resolvedAt: null });
});

const users = new UserRepository();

test('pengguna: PII didekripsi; kolom opsional null', async () => {
  const at = new Date('2026-12-29T00:00:00Z');
  const { findByPk } = stubModel(AppUser, { findByPk: {
    appUsersId: 7, name: pii().encrypt('Andi'), email: pii().encrypt('andi@contoh.id'), role: 'NASABAH', phone: null,
    isActive: 1, createdAt: at, updatedAt: at, dataConsentAt: null, branchesId: null,
  } });
  const user = await users.findById(7, TX);
  assert.equal(user.name, 'Andi');
  assert.equal(user.email, 'andi@contoh.id');
  assert.equal(user.phone, null);
  assert.equal(user.isActive, true);
  assert.equal(user.branchesId, null);
  assert.equal(user.dataConsentAt, null);
  assert.equal(args(findByPk)[1].transaction, TX.transaction);

  mock.restoreAll();
  stubModel(AppUser, { findByPk: { appUsersId: 8, name: 'x', email: 'y', role: 'STAFF', phone: pii().encrypt('0812'), isActive: 0,
    dataConsentAt: at, branchesId: 3 } });
  const staff = await users.findById(8);
  assert.equal(staff.phone, '0812');
  assert.equal(staff.branchesId, 3);

  mock.restoreAll();
  stubModel(AppUser, { findByPk: null });
  assert.equal(await users.findById(404), null);
});
