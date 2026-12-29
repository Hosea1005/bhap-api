import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { Approval, Developer } from '../../src/database/models/index.js';
import DeveloperRepository from '../../src/repositories/developerRepository.js';
import ApprovalRepository from '../../src/repositories/approvalRepository.js';
import pii from '../../src/database/pii.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

// ---- DeveloperRepository ------------------------------------------------------------

const developers = new DeveloperRepository();
const at = new Date('2026-12-01T00:00:00Z');
const devRow = (overrides = {}) => ({
  developersId: 2, name: 'PT Asri', contactPerson: null, phone: null, email: null, address: null,
  pksValidUntil: new Date('2027-06-30T00:00:00Z'), description: null, logoKey: null, isActive: 1, propertyCount: '4',
  createdAt: at, updatedAt: null, ...overrides,
});

test('findById: kolom opsional null, jumlah properti angka, tanggal PKS tanpa jam', async () => {
  const { findByPk } = stubModel(Developer, { findByPk: devRow() });
  assert.deepEqual(await developers.findById(2, TX), {
    developersId: 2, name: 'PT Asri', contactPerson: null, phone: null, email: null, address: null,
    pksValidUntil: '2027-06-30', description: null, logoKey: null, propertyCount: 4, isActive: true,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: null,
  });
  assert.equal(args(findByPk)[1].transaction, TX.transaction);

  mock.restoreAll();
  stubModel(Developer, { findByPk: null });
  assert.equal(await developers.findById(404), null);
});

test('list berhalaman dan listPublic hanya developer aktif dengan field publik', async () => {
  const { count, findAll } = stubModel(Developer, { count: 1, findAll: [devRow({ propertyCount: null, description: 'D', logoKey: 'l.png' })] });
  const page = await developers.list({ page: 2, pageSize: 10 });
  assert.equal(page.total, 1);
  assert.equal(page.items[0].propertyCount, 0);
  assert.equal(args(findAll)[0].offset, 10);
  assert.equal(count.mock.callCount(), 1);

  assert.deepEqual(await developers.listPublic(), [{ developersId: 2, name: 'PT Asri', description: 'D', logoKey: 'l.png', propertyCount: 0 }]);
  assert.deepEqual(args(findAll, 1)[0].where, { isActive: 1 });
});

test('findByName: perbandingan TRIM + UPPER', async () => {
  const { findOne } = stubModel(Developer, { findOne: { developersId: 2 } });
  assert.deepEqual(await developers.findByName(' pt asri ', TX), { developersId: 2 });
  assert.equal(args(findOne)[0].where.attribute.fn, 'UPPER');
  mock.restoreAll();
  stubModel(Developer, { findOne: null });
  assert.equal(await developers.findByName('x'), null);
});

test('create: opsional null, PKS jadi TO_DATE; lalu dibaca ulang', async () => {
  const { create } = stubModel(Developer, { create: { developersId: 9 }, findByPk: devRow({ developersId: 9 }) });
  assert.equal((await developers.create({ name: 'PT Baru', pksValidUntil: '2027-12-31' }, TX)).developersId, 9);
  const [values] = args(create);
  assert.equal(values.contactPerson, null);
  assert.equal(values.pksValidUntil.args[0], '2027-12-31');

  await developers.create({ name: 'PT Lengkap', contactPerson: 'A', phone: '1', email: 'e', address: 'x', description: 'd' });
  assert.equal(args(create, 1)[0].pksValidUntil, null);
  assert.equal(args(create, 1)[0].description, 'd');
});

test('update: hanya field terkirim; description/logo/PKS boleh dikosongkan', async () => {
  const { update } = stubModel(Developer, { update: [1], findByPk: devRow() });
  await developers.update(2, { name: 'Baru', contactPerson: 'B', phone: '1', email: 'e', address: 'a',
    pksValidUntil: null, description: null, logoKey: 'logo.png', isActive: false }, TX);
  const [values, options] = args(update);
  assert.equal(values.name, 'Baru');
  assert.equal(values.pksValidUntil, null);
  assert.equal(values.description, null);
  assert.equal(values.logoKey, 'logo.png');
  assert.equal(values.isActive, 0);
  assert.equal(literalText(values.updatedAt), 'SYSTIMESTAMP');
  assert.deepEqual(options.where, { developersId: 2 });

  await developers.update(2, { name: null });
  assert.deepEqual(Object.keys(args(update, 1)[0]), ['updatedAt']);
});

// ---- ApprovalRepository -------------------------------------------------------------

const approvals = new ApprovalRepository();
const approvalRow = (overrides = {}) => ({
  approvalsId: 1, applicationsId: 12, reviewerId: 2, action: 'APPROVE', actorRole: null, notes: null, approvedAmount: null,
  approvedInstallment: null, suggestionsJson: null, requestedDocsJson: null, dueDate: null, createdAt: at,
  reviewer: { name: pii().encrypt('Siti') }, ...overrides,
});

test('create: saran dan dokumen diminta disimpan sebagai JSON; default peran STAFF', async () => {
  const { create } = stubModel(Approval, { create: {} });
  await approvals.create({ applicationsId: 12, reviewerId: 2, action: 'REVISE', suggestions: ['a'], requestedDocs: ['KTP'], dueDate: '2027-01-05' }, TX);
  const [values, options] = args(create);
  assert.equal(values.actorRole, 'STAFF');
  assert.equal(values.suggestionsJson, '["a"]');
  assert.equal(values.requestedDocsJson, '["KTP"]');
  assert.equal(values.dueDate.args[0], '2027-01-05');
  assert.equal(options.transaction, TX.transaction);

  await approvals.create({ applicationsId: 12, reviewerId: 3, action: 'APPROVE', actorRole: 'APPROVER', notes: 'ok',
    approvedAmount: 1, approvedInstallment: 2 });
  const [second] = args(create, 1);
  assert.equal(second.suggestionsJson, null);
  assert.equal(second.dueDate, null);
  assert.equal(second.approvedAmount, 1);
});

test('listByApplication: nama reviewer didekripsi, JSON diurai, data lama tetap terbaca', async () => {
  const { findAll } = stubModel(Approval, { findAll: [
    approvalRow(),
    approvalRow({ approvalsId: 2, actorRole: 'APPROVER', suggestionsJson: '["x"]', requestedDocsJson: 'rusak{', dueDate: new Date('2027-01-05T00:00:00Z'),
      notes: 'n', approvedAmount: 5, approvedInstallment: 6, reviewer: null }),
  ] });
  const [first, second] = await approvals.listByApplication(12);
  assert.equal(first.reviewerName, 'Siti');
  assert.equal(first.actorRole, 'STAFF');
  assert.equal(first.suggestions, null);
  assert.deepEqual(second.suggestions, ['x']);
  assert.equal(second.requestedDocs, null, 'JSON rusak tidak menggagalkan daftar');
  assert.equal(second.dueDate, '2027-01-05');
  assert.equal(second.reviewerName, null);
  assert.deepEqual(args(findAll)[0].where, { applicationsId: 12 });

  assert.equal((await approvals.findLatestByApplication(12)).approvalsId, 2);
  mock.restoreAll();
  stubModel(Approval, { findAll: [] });
  assert.equal(await approvals.findLatestByApplication(12), null);
});

test('findLatestRecommendation: rekomendasi APPROVE terakhir dari STAFF', async () => {
  const { findOne } = stubModel(Approval, { findOne: { approvalsId: 3, reviewerId: 2, createdAt: at, extra: 1 } });
  assert.deepEqual(await approvals.findLatestRecommendation(12, TX), { approvalsId: 3, reviewerId: 2, createdAt: at });
  assert.deepEqual(args(findOne)[0].where, { applicationsId: 12, actorRole: 'STAFF', action: 'APPROVE' });
  mock.restoreAll();
  stubModel(Approval, { findOne: null });
  assert.equal(await approvals.findLatestRecommendation(12), null);
});
