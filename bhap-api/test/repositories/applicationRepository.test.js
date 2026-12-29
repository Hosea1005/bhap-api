import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Op } from 'sequelize';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { AppUser, Application as ApplicationRow, ApplicationCounter } from '../../src/database/models/index.js';
import ApplicationRepository, { currentYearWib } from '../../src/repositories/applicationRepository.js';
import Application from '../../src/models/Application.js';
import pii from '../../src/database/pii.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

const repo = new ApplicationRepository({ numberPrefix: 'KPR' });
const enc = (value) => pii().encrypt(value);

const row = (overrides = {}) => ({
  applicationsId: 12, applicationNumber: 'KPR-2026-0012', appUsersId: 7, propertiesId: 5, ratesId: 1, branchesId: 3,
  loanAmount: 500_000_000, tenorMonths: 240, dpPercentage: 20, propertyPriceSnapshot: 625_000_000,
  interestRateSnapshot: 7.5, monthlyInstallment: 4_000_000, monthlyIncome: enc(15_000_000), existingInstallment: enc(0),
  birthDate: enc('1990-05-17'), maritalStatus: enc('MENIKAH'), address: null, employmentStatus: 'KARYAWAN_TETAP',
  companyName: enc('PT Maju'), position: null, employmentDurationMonths: 36, statementsAccepted: 1,
  revisionDueDate: new Date('2027-01-05T00:00:00Z'), status: 'SUBMITTED', submittedAt: new Date('2026-12-01T00:00:00Z'),
  ...overrides,
});

test('findById: kolom pribadi didekripsi menjadi model Application', async () => {
  const { findByPk } = stubModel(ApplicationRow, { findByPk: row() });
  const app = await repo.findById(12, TX);

  assert.ok(app instanceof Application);
  assert.equal(app.monthlyIncome, 15_000_000);
  assert.equal(app.maritalStatus, 'MENIKAH');
  assert.equal(app.companyName, 'PT Maju');
  assert.equal(app.address, null);
  assert.equal(app.revisionDueDate, '2027-01-05');
  assert.equal(app.statementsAccepted, true);
  assert.equal(args(findByPk)[0], 12);
  assert.equal(args(findByPk)[1].transaction, TX.transaction);

  mock.restoreAll();
  stubModel(ApplicationRow, { findByPk: row({ statementsAccepted: null }) });
  assert.equal((await repo.findById(12)).statementsAccepted, false);

  mock.restoreAll();
  stubModel(ApplicationRow, { findByPk: null });
  assert.equal(await repo.findById(404), null);
});

test('findDetailById: properti, suku bunga, cabang, dan pemohon (didekripsi)', async () => {
  stubModel(ApplicationRow, { findByPk: row({
    property: { name: 'Griya', city: 'Bekasi', area: null, province: 'Jabar', price: 625_000_000 },
    rate: { rateName: 'Fix 3 th', interestRate: 7.5 },
    applicant: { name: enc('Andi'), email: enc('andi@example.com'), phone: null },
    branch: { name: 'KC Bekasi', address: 'Jl. A', city: 'Bekasi' },
  }) });
  const detail = await repo.findDetailById(12);
  assert.equal(detail.application.applicationsId, 12);
  assert.deepEqual(detail.property, { propertiesId: 5, name: 'Griya', city: 'Bekasi', area: null, province: 'Jabar', price: 625_000_000 });
  assert.deepEqual(detail.rate, { ratesId: 1, rateName: 'Fix 3 th', interestRate: 7.5 });
  assert.deepEqual(detail.branch, { branchesId: 3, name: 'KC Bekasi', address: 'Jl. A', city: 'Bekasi' });
  assert.deepEqual(detail.applicant, { appUsersId: 7, name: 'Andi', email: 'andi@example.com', phone: null });

  mock.restoreAll();
  stubModel(ApplicationRow, { findByPk: row({ branchesId: null, property: { area: 'Barat' }, rate: {}, applicant: {}, branch: {} }) });
  const noBranch = await repo.findDetailById(12);
  assert.equal(noBranch.branch, null);
  assert.equal(noBranch.property.area, 'Barat');
  assert.equal(noBranch.applicant.name, null);

  mock.restoreAll();
  stubModel(ApplicationRow, { findByPk: null });
  assert.equal(await repo.findDetailById(404), null);
});

const listRow = (overrides = {}) => ({
  applicationsId: 12, applicationNumber: 'KPR-2026-0012', status: 'UNDER_REVIEW', submittedAt: new Date('2026-12-01T00:00:00Z'),
  decidedAt: null, loanAmount: 1, tenorMonths: 240, monthlyInstallment: 1, revisionDueDate: null, hasRequestedDocs: 1,
  akadScheduledAt: null, approverRevisionCount: null, riskTier: null, submittedForApprovalAt: null, decidedByRole: 'APPROVER',
  propertyUnavailable: null,
  property: { name: 'Griya', area: null, city: 'Bekasi' }, applicant: { name: enc('Andi Pratama') }, branch: null,
  ...overrides,
});

test('search nasabah: daftar milik sendiri tanpa kolom petugas', async () => {
  const { count, findAll } = stubModel(ApplicationRow, { count: 1, findAll: [listRow()] });
  const result = await repo.search({ appUsersId: 7, statuses: ['SUBMITTED'] }, { page: 1, pageSize: 20 });

  assert.equal(result.total, 1);
  const [item] = result.items;
  assert.equal(item.applicantName, 'Andi Pratama');
  assert.equal(item.branchName, null);
  assert.equal(item.hasRequestedDocs, true);
  assert.equal('riskTier' in item, false);
  const where = args(count)[0].where[Op.and];
  assert.deepEqual(where, [{ appUsersId: 7 }, { status: { [Op.in]: ['SUBMITTED'] } }]);
  assert.deepEqual(args(findAll)[0].order, [['submittedAt', 'DESC'], ['applicationsId', 'DESC']]);
});

test('search petugas: cabang, kota, tanggal, kolom tambahan, dan urutan khusus', async () => {
  const { count, findAll } = stubModel(ApplicationRow, { count: 2, findAll: [
    listRow({ decidedAt: new Date('2026-12-10T00:00:00Z'), approverRevisionCount: '1', riskTier: 'LOW',
      propertyUnavailable: 1, branch: { name: 'KC Bekasi' }, property: { name: 'G', area: 'Barat', city: 'Bekasi' } }),
    listRow(),
  ] });
  const result = await repo.search(
    { branchScope: 3, city: 'bekasi', branchesId: 3, from: '2026-12-01', to: '2026-12-31', officerView: true, sort: 'akadScheduledAt' },
    { page: 1, pageSize: 20 }
  );
  const [decided, pending] = result.items;
  assert.equal(decided.decidedByRole, 'APPROVER');
  assert.equal(decided.riskTier, 'LOW');
  assert.equal(decided.approverRevisionCount, 1);
  assert.equal(decided.propertyUnavailable, true);
  assert.equal(decided.branchName, 'KC Bekasi');
  assert.equal(decided.propertyArea, 'Barat');
  assert.equal(pending.decidedByRole, null, 'belum diputus: peran pemutus kosong');
  assert.equal(pending.approverRevisionCount, 0);
  assert.equal(pending.propertyUnavailable, false);

  const where = args(count)[0].where[Op.and];
  assert.deepEqual(where[0], { branchesId: 3 });
  assert.deepEqual(where[2], { branchesId: 3 });
  assert.equal(where[3].submittedAt[Op.gte].args[0], '2026-12-01');
  assert.equal(where[4].submittedAt[Op.lt].args[0], '2027-01-01', 'to inklusif: < hari berikutnya');
  assert.match(literalText(args(findAll)[0].order[0]), /gry_akad_schedules/);
});

test('search: petugas tanpa cabang tidak melihat apa pun', async () => {
  const { count } = stubModel(ApplicationRow, { count: 0, findAll: [] });
  await repo.search({ branchScope: null }, { page: 1, pageSize: 20 });
  assert.equal(literalText(args(count)[0].where[Op.and][0]), '1 = 0');
});

test('search q: nomor pengajuan atau nama nasabah (dicocokkan setelah dekripsi)', async () => {
  const users = stubModel(AppUser, { findAll: [
    { appUsersId: 7, name: enc('Andi Pratama') }, { appUsersId: 8, name: enc('Budi') }, { appUsersId: 9, name: null },
  ] });
  const { count } = stubModel(ApplicationRow, { count: 0, findAll: [] });

  await repo.search({ q: 'andi' }, { page: 1, pageSize: 20 });
  const [byNameOrNumber] = args(count)[0].where[Op.and];
  assert.deepEqual(byNameOrNumber[Op.or][1], { appUsersId: { [Op.in]: [7] } });
  assert.deepEqual(args(users.findAll)[0].where, { role: 'NASABAH' });

  await repo.search({ q: 'KPR-2026' }, { page: 1, pageSize: 20 });
  const [numberOnly] = args(count, 1)[0].where[Op.and];
  assert.equal(numberOnly[Op.or], undefined, 'tidak ada nama cocok: hanya nomor');

  await repo.search({ q: '   ' }, { page: 1, pageSize: 20 });
  assert.equal(users.findAll.mock.callCount(), 2, 'q kosong setelah trim tidak membaca pengguna');
});

test('findActiveByUser: pengajuan aktif terbaru', async () => {
  const { findOne } = stubModel(ApplicationRow, { findOne: row() });
  assert.equal((await repo.findActiveByUser(7, TX)).applicationsId, 12);
  assert.equal(args(findOne)[0].where.appUsersId, 7);
  assert.ok(args(findOne)[0].where.status[Op.in].includes('SUBMITTED'));

  mock.restoreAll();
  stubModel(ApplicationRow, { findOne: null });
  assert.equal(await repo.findActiveByUser(7), null);
});

test('nextApplicationNumber: penghitung per tahun WIB, dibuat bila belum ada', async () => {
  const year = currentYearWib();
  const counter = stubModel(ApplicationCounter, { count: 0, create: {}, increment: [], findByPk: { lastValue: '7' } });
  assert.equal(await repo.nextApplicationNumber(TX), `KPR-${year}-0007`);
  assert.deepEqual(args(counter.create)[0], { year, lastValue: 0 });
  assert.equal(args(counter.increment)[1].by, 1);

  mock.restoreAll();
  const existing = stubModel(ApplicationCounter, { count: 1, create: {}, increment: [], findByPk: { lastValue: 12345 } });
  assert.equal(await repo.nextApplicationNumber(), `KPR-${year}-12345`);
  assert.equal(existing.create.mock.callCount(), 0);
});

test('nextApplicationNumber: balapan membuat penghitung diabaikan, error lain diteruskan', async () => {
  stubModel(ApplicationCounter, {
    count: 0,
    create: () => { throw Object.assign(new Error('dup'), { name: 'SequelizeUniqueConstraintError' }); },
    increment: [],
    findByPk: { lastValue: 1 },
  });
  assert.match(await repo.nextApplicationNumber(), /-0001$/);

  mock.restoreAll();
  stubModel(ApplicationCounter, { count: 0, create: () => { throw new Error('koneksi putus'); } });
  await assert.rejects(repo.nextApplicationNumber(), /koneksi putus/);
});

test('currentYearWib: pergantian tahun mengikuti WIB (UTC+7)', () => {
  assert.equal(currentYearWib(new Date('2026-12-31T16:59:59Z')), 2026);
  assert.equal(currentYearWib(new Date('2026-12-31T17:00:00Z')), 2027);
});

test('create: data pribadi dienkripsi, nilai opsional jadi null, lalu dibaca ulang', async () => {
  const { create, findByPk } = stubModel(ApplicationRow, { create: { applicationsId: 12 }, findByPk: row() });
  const app = await repo.create({
    applicationNumber: 'KPR-2026-0012', appUsersId: 7, propertiesId: 5, ratesId: 1, loanAmount: 1, tenorMonths: 240,
    dpPercentage: 20, propertyPriceSnapshot: 1, interestRateSnapshot: 7.5, monthlyInstallment: 1, monthlyIncome: 15_000_000,
    birthDate: '1990-05-17', employmentStatus: 'KARYAWAN_TETAP', employmentDurationMonths: 36, statementsAccepted: true,
    status: 'SUBMITTED',
  }, TX);
  assert.equal(app.applicationsId, 12);
  const [values, options] = args(create);
  assert.equal(pii().decrypt(values.monthlyIncome), '15000000');
  assert.equal(pii().decrypt(values.existingInstallment), '0');
  assert.equal(values.branchesId, null);
  assert.equal(values.maritalStatus, null);
  assert.equal(values.statementsAccepted, 1);
  assert.equal(options.transaction, TX.transaction);
  assert.equal(args(findByPk)[1].transaction, TX.transaction);

  await repo.create({ statementsAccepted: false, branchesId: 3, dpSource: 'TABUNGAN', existingInstallment: 2, address: 'Jl. A',
    maritalStatus: 'LAJANG', companyName: 'PT', position: 'Staf', previousApplicationsId: 9 });
  const [second] = args(create, 1);
  assert.equal(second.statementsAccepted, 0);
  assert.equal(second.previousApplicationsId, 9);
  assert.equal(pii().decrypt(second.position), 'Staf');
});

test('transitionStatus: optimistic lock pada status asal; decidedAt set/keep/hapus', async () => {
  const { update } = stubModel(ApplicationRow, { update: [1] });
  assert.equal(await repo.transitionStatus(12, 'PENDING_APPROVAL', 'APPROVED', true, TX), 1);
  let [values, options] = args(update);
  assert.deepEqual(options.where, { applicationsId: 12, status: 'PENDING_APPROVAL' });
  assert.equal(literalText(values.decidedAt), 'SYSTIMESTAMP');
  assert.equal(values.revisionDueDate, null);

  await repo.transitionStatus(12, 'A', 'B', 'set');
  assert.equal(literalText(args(update, 1)[0].decidedAt), 'SYSTIMESTAMP');

  await repo.transitionStatus(12, 'A', 'B', 'keep');
  assert.equal('decidedAt' in args(update, 2)[0], false);

  await repo.transitionStatus(12, 'UNDER_REVIEW', 'DOCUMENT_REVISION', false, TX,
    { revisionDueDate: '2027-01-05', incrementApproverRevision: true });
  [values] = args(update, 3);
  assert.equal(values.decidedAt, null);
  assert.equal(values.revisionDueDate.args[0], '2027-01-05');
  assert.equal(literalText(values.approverRevisionCount), 'APPROVER_REVISION_COUNT + 1');
});
