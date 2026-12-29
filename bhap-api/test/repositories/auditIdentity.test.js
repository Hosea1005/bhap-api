import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Op } from 'sequelize';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { ApplicantIdentity, AuditLog } from '../../src/database/models/index.js';
import AuditLogRepository from '../../src/repositories/auditLogRepository.js';
import ApplicantIdentityRepository from '../../src/repositories/applicantIdentityRepository.js';
import pii from '../../src/database/pii.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

const audit = new AuditLogRepository();

test('audit: tiap perubahan satu baris; objek di-JSON-kan, nilai dipotong 4000, alasan 500', async () => {
  const { create } = stubModel(AuditLog, { create: {} });
  await audit.createMany([
    { entityType: 'RATE', entityId: 1, field: 'interestRate', oldValue: 7.5, newValue: 8 },
    { entityType: 'PARAM', entityId: 2, field: 'tiers', oldValue: null, newValue: { a: 1 } },
    { entityType: 'PARAM', entityId: 3, field: 'note', oldValue: undefined, newValue: 'x'.repeat(5000) },
  ], { changedBy: 2, reason: 'r'.repeat(600) }, TX);

  assert.equal(create.mock.callCount(), 3);
  assert.deepEqual(args(create)[0], { entityType: 'RATE', entityId: 1, field: 'interestRate', oldValue: '7.5', newValue: '8',
    changedBy: 2, reason: 'r'.repeat(500) });
  assert.equal(args(create)[1].transaction, TX.transaction);
  assert.equal(args(create, 1)[0].oldValue, null);
  assert.equal(args(create, 1)[0].newValue, '{"a":1}');
  assert.equal(args(create, 2)[0].newValue.length, 4000);

  await audit.createMany([{ entityType: 'X', entityId: 1, field: 'f', oldValue: 1, newValue: 2 }], {});
  assert.equal(args(create, 3)[0].changedBy, null);
  assert.equal(args(create, 3)[0].reason, null);
});

test('audit: pencarian per tipe/entitas, nama pengubah didekripsi', async () => {
  const at = new Date('2026-12-29T00:00:00Z');
  const { count, findAll } = stubModel(AuditLog, { count: 2, findAll: [
    { auditId: 1, entityType: 'RATE', entityId: 1, field: 'f', oldValue: '1', newValue: '2', changedAt: at, reason: 'naik', actor: { name: pii().encrypt('Siti') } },
    { auditId: 2, entityType: 'RATE', entityId: 1, field: 'f', changedAt: at, actor: null },
  ] });
  const result = await audit.search({ entityTypes: ['RATE'], entityId: 1 }, { page: 1, pageSize: 20 });
  assert.equal(result.total, 2);
  assert.equal(result.items[0].changedByName, 'Siti');
  assert.equal(result.items[1].oldValue, null);
  assert.equal(result.items[1].reason, null);
  assert.equal(result.items[1].changedByName, null);
  assert.deepEqual(args(count)[0].where.entityType[Op.in], ['RATE']);
  assert.equal(args(findAll)[0].where.entityId, 1);

  await audit.search({ entityTypes: [] }, { page: 1, pageSize: 20 });
  assert.deepEqual(args(count, 1)[0].where, {});
});

const identities = new ApplicantIdentityRepository();
const at = new Date('2026-12-29T00:00:00Z');

test('identitas: belum pernah diekstrak -> ktp/npwp null', async () => {
  stubModel(ApplicantIdentity, { findByPk: null });
  assert.deepEqual(await identities.findByUserId(7), { ktp: null, npwp: null });
});

test('identitas: KTP didekripsi (termasuk tanggal lahir); NPWP belum diekstrak', async () => {
  stubModel(ApplicantIdentity, { findByPk: {
    nik: pii().encrypt('3201010101900001'), ktpName: pii().encrypt('ANDI'), birthDate: pii().encrypt('1990-01-01'),
    ktpExtractedAt: at, npwpExtractedAt: null,
  } });
  const { ktp, npwp } = await identities.findByUserId(7);
  assert.equal(ktp.nik, '3201010101900001');
  assert.equal(ktp.ktpName, 'ANDI');
  assert.equal(ktp.address, null);
  assert.ok(ktp.birthDate);
  assert.equal(ktp.extractedAt, at.toISOString());
  assert.equal(npwp, null);
});

test('identitas: simpan memperbarui baris yang ada tanpa menimpa field kosong', async () => {
  const { update, create } = stubModel(ApplicantIdentity, { update: [1], create: {} });
  await identities.save(7, 'NPWP', { npwpNumber: '12.345', npwpName: '' }, TX);
  const [values, options] = args(update);
  assert.equal(pii().decrypt(values.npwpNumber), '12.345');
  assert.equal('npwpName' in values, false, 'string kosong tidak menghapus nilai lama');
  assert.equal(literalText(values.npwpExtractedAt), 'SYSTIMESTAMP');
  assert.deepEqual(options.where, { appUsersId: 7 });
  assert.equal(options.transaction, TX.transaction);
  assert.equal(create.mock.callCount(), 0);
});

test('identitas: baris baru dibuat; balapan unique diulang sebagai update; error lain diteruskan', async () => {
  const fresh = stubModel(ApplicantIdentity, { update: [0], create: {} });
  await identities.save(7, 'KTP', { nik: '3201', ktpName: 'ANDI' });
  const [values] = args(fresh.create);
  assert.equal(values.appUsersId, 7);
  assert.equal(values.address, null);
  assert.equal(literalText(values.ktpExtractedAt), 'SYSTIMESTAMP');

  mock.restoreAll();
  const race = stubModel(ApplicantIdentity, { update: [0], create: () => { throw Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }); } });
  await identities.save(7, 'KTP', { nik: '3201' });
  assert.equal(race.update.mock.callCount(), 2);

  mock.restoreAll();
  stubModel(ApplicantIdentity, { update: [0], create: () => { throw new Error('ORA-01400'); } });
  await assert.rejects(identities.save(7, 'KTP', {}), /ORA-01400/);

  await assert.rejects(identities.save(7, 'SIM', {}), /docType tidak dikenal: SIM/);
});
