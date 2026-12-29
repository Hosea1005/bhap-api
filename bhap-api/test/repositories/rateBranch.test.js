import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Op } from 'sequelize';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { Branch, Rate } from '../../src/database/models/index.js';
import RateRepository from '../../src/repositories/rateRepository.js';
import BranchRepository from '../../src/repositories/branchRepository.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

const rates = new RateRepository();
const rateRow = (overrides = {}) => ({
  ratesId: 1, rateName: 'Fix 3 th', interestRate: 7.5, fixedPeriodMonths: null, minTenorMonths: 12, maxTenorMonths: 360,
  isActive: 1, effectiveDate: new Date('2026-01-01T00:00:00Z'), createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: null,
  ...overrides,
});

test('rate: findById memetakan boolean dan tanggal berlaku', async () => {
  stubModel(Rate, { findByPk: rateRow() });
  const rate = await rates.findById(1, TX);
  assert.equal(rate.isActive, true);
  assert.equal(rate.effectiveDate, '2026-01-01');
  assert.equal(rate.fixedPeriodMonths, null);
  assert.equal(rate.updatedAt, null);
  mock.restoreAll();
  stubModel(Rate, { findByPk: null });
  assert.equal(await rates.findById(404), null);
});

test('rate: list default hanya aktif; termasuk nonaktif; sebelum tanggal tertentu', async () => {
  const { findAll } = stubModel(Rate, { findAll: [rateRow()] });
  await rates.list();
  await rates.list({ includeInactive: true, effectiveBefore: '2026-12-01' });
  assert.deepEqual(args(findAll)[0].where, { isActive: 1 });
  const where = args(findAll, 1)[0].where;
  assert.equal(where.isActive, undefined);
  assert.equal(where.effectiveDate[Op.lt].args[0], '2026-12-01');
  assert.deepEqual(args(findAll)[0].order, [['interestRate', 'ASC'], ['ratesId', 'ASC']]);
});

test('rate: countActive, create, dan update parsial', async () => {
  const { count, create, update } = stubModel(Rate, { count: 2, create: { ratesId: 3 }, update: [1], findByPk: rateRow() });
  assert.equal(await rates.countActive(), 2);
  assert.deepEqual(args(count)[0].where, { isActive: 1 });

  await rates.create({ rateName: 'A', interestRate: 7, minTenorMonths: 12, maxTenorMonths: 240 }, TX);
  assert.deepEqual(args(create)[0], { rateName: 'A', interestRate: 7, fixedPeriodMonths: null, minTenorMonths: 12, maxTenorMonths: 240 });
  await rates.create({ rateName: 'B', interestRate: 7, fixedPeriodMonths: 36, minTenorMonths: 12, maxTenorMonths: 240,
    isActive: false, effectiveDate: '2027-01-01' });
  assert.equal(args(create, 1)[0].isActive, 0);
  assert.equal(args(create, 1)[0].effectiveDate.args[0], '2027-01-01');

  await rates.update(1, { rateName: 'C', interestRate: 8, fixedPeriodMonths: null, minTenorMonths: 6, maxTenorMonths: 120, isActive: true }, TX);
  const [values, options] = args(update);
  assert.equal(values.fixedPeriodMonths, null);
  assert.equal(values.isActive, 1);
  assert.equal(literalText(values.updatedAt), 'SYSTIMESTAMP');
  assert.deepEqual(options.where, { ratesId: 1 });
  await rates.update(1, {});
  assert.deepEqual(Object.keys(args(update, 1)[0]), ['updatedAt']);
});

const branches = new BranchRepository();
const branchRow = (overrides = {}) => ({
  branchesId: 3, name: 'KC Bekasi', address: 'Jl. A', city: 'Bekasi', estimatedProcessingDays: null, isActive: 1,
  latitude: null, longitude: 106.9, ...overrides,
});

test('branch: findById dan list dengan filter kota/q, tanpa batas bila limit 0', async () => {
  stubModel(Branch, { findByPk: branchRow() });
  assert.deepEqual(await branches.findById(3, TX), { branchesId: 3, name: 'KC Bekasi', address: 'Jl. A', city: 'Bekasi',
    estimatedProcessingDays: null, isActive: true, latitude: null, longitude: 106.9 });
  mock.restoreAll();
  stubModel(Branch, { findByPk: null });
  assert.equal(await branches.findById(404), null);

  mock.restoreAll();
  const { findAll } = stubModel(Branch, { findAll: [branchRow()] });
  await branches.list();
  assert.deepEqual(args(findAll)[0].where[Op.and], [{ isActive: 1 }]);
  assert.equal(args(findAll)[0].limit, 100);

  await branches.list({ city: 'bekasi', q: 'sudirman', includeInactive: true, limit: 0 });
  const options = args(findAll, 1)[0];
  assert.equal(options.where[Op.and].length, 2);
  assert.equal(options.where[Op.and][1][Op.or].length, 2);
  assert.equal('limit' in options, false);
});

test('branch: create (aktif kecuali false) dan update parsial', async () => {
  const { create, update } = stubModel(Branch, { create: { branchesId: 9 }, update: [1], findByPk: branchRow() });
  await branches.create({ name: 'KC Baru', address: 'Jl. B', city: 'Bogor' }, TX);
  assert.equal(args(create)[0].isActive, 1);
  assert.equal(args(create)[0].latitude, null);
  await branches.create({ name: 'KC Tutup', address: 'x', city: 'y', isActive: false, estimatedProcessingDays: 5, latitude: 1, longitude: 2 });
  assert.equal(args(create, 1)[0].isActive, 0);
  assert.equal(args(create, 1)[0].estimatedProcessingDays, 5);

  await branches.update(3, { name: 'N', address: 'A', city: 'C', estimatedProcessingDays: null, isActive: false, latitude: null, longitude: 1 }, TX);
  const [values, options] = args(update);
  assert.equal(values.isActive, 0);
  assert.equal(values.estimatedProcessingDays, null);
  assert.equal(values.latitude, null);
  assert.deepEqual(options.where, { branchesId: 3 });
  await branches.update(3, { isActive: true });
  assert.equal(args(update, 1)[0].isActive, 1);
  assert.equal('name' in args(update, 1)[0], false);
});
