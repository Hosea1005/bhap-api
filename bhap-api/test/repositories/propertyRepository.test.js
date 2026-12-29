import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Op } from 'sequelize';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { Application, Property, PropertyFacility, Simulation } from '../../src/database/models/index.js';
import PropertyRepository from '../../src/repositories/propertyRepository.js';
import { ConflictError } from '../../src/errors/index.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

const repo = new PropertyRepository();
const at = new Date('2026-12-01T00:00:00.000Z');

const row = (overrides = {}) => ({
  propertiesId: 5, developersId: 2, name: 'Griya Asri', price: 650_000_000, city: 'Bekasi', area: null,
  province: 'Jawa Barat', bedrooms: 3, bathrooms: null, landArea: 90, buildingArea: null, type: 'RUMAH',
  status: 'AVAILABLE', unitQuota: 10, approvedCount: '4', latitude: null, longitude: null, primaryImageId: null,
  createdAt: at, updatedAt: at, address: null,
  developer: { name: 'PT Asri', isActive: 1, description: null, logoKey: 'logo.png', phone: null, email: 'a@b.c' },
  ...overrides,
});

test('findById: item daftar + alamat, sisa unit dihitung, transaksi diteruskan', async () => {
  const { findOne } = stubModel(Property, { findOne: row({ address: 'Jl. A' }) });
  const item = await repo.findById(5, TX);

  assert.equal(item.unitsRemaining, 6);
  assert.equal(item.address, 'Jl. A');
  assert.equal(item.developerName, 'PT Asri');
  assert.equal(item.developerActive, true);
  assert.equal(item.createdAt, '2026-12-01T00:00:00.000Z');
  assert.equal(item.area, null);
  const [options] = args(findOne);
  assert.deepEqual(options.where, { propertiesId: 5 });
  assert.equal(options.transaction, TX.transaction);
  assert.equal(options.include[0].as, 'developer');
  assert.equal(options.include[0].required, true);
});

test('findById: tidak ada -> null; tanpa kuota -> unitsRemaining null; tidak pernah negatif', async () => {
  stubModel(Property, { findOne: null });
  assert.equal(await repo.findById(404), null);

  mock.restoreAll();
  stubModel(Property, { findOne: row({ unitQuota: null }) });
  assert.equal((await repo.findById(5)).unitsRemaining, null);

  mock.restoreAll();
  stubModel(Property, { findOne: row({ unitQuota: 2, approvedCount: 5 }) });
  assert.equal((await repo.findById(5)).unitsRemaining, 0);

  mock.restoreAll();
  stubModel(Property, { findOne: row({ unitQuota: 2, approvedCount: null }) });
  assert.equal((await repo.findById(5)).unitsRemaining, 2);
});

test('findForAudit: informasi properti dan fasilitas dirangkai jadi satu teks', async () => {
  stubModel(Property, { findOne: row({ hasPdamLine: 1, hasPhoneLine: 0, certificateType: 'SHM' }) });
  stubModel(PropertyFacility, { findAll: [{ name: 'Kolam' }, { name: 'Taman' }] });
  const audit = await repo.findForAudit(5);
  assert.equal(audit.facilities, 'Kolam, Taman');
  assert.equal(audit.hasPdamLine, true);
  assert.equal(audit.hasPhoneLine, false);
  assert.equal(audit.certificateType, 'SHM');
  assert.equal(audit.clusterTower, null);

  mock.restoreAll();
  stubModel(Property, { findOne: row() });
  stubModel(PropertyFacility, { findAll: [] });
  assert.equal((await repo.findForAudit(5)).facilities, null);

  mock.restoreAll();
  stubModel(Property, { findOne: null });
  assert.equal(await repo.findForAudit(404), null);
});

test('replaceFacilities: hapus lama, simpan baru berurutan; daftar kosong hanya menghapus', async () => {
  const { destroy, bulkCreate } = stubModel(PropertyFacility, { destroy: 1, bulkCreate: [] });
  await repo.replaceFacilities(5, ['Kolam', 'Taman'], TX);
  assert.deepEqual(args(destroy)[0].where, { propertiesId: 5 });
  assert.deepEqual(args(bulkCreate)[0], [
    { propertiesId: 5, name: 'Kolam', sortOrder: 1 },
    { propertiesId: 5, name: 'Taman', sortOrder: 2 },
  ]);
  assert.equal(args(bulkCreate)[1].transaction, TX.transaction);

  await repo.replaceFacilities(5, []);
  assert.equal(bulkCreate.mock.callCount(), 1);
});

test('findDetailById: developer lengkap dan fasilitas sebagai daftar', async () => {
  stubModel(Property, { findOne: row({ description: 'Deskripsi', developerPropertyCount: '7' }) });
  stubModel(PropertyFacility, { findAll: [{ name: 'Kolam' }] });
  const detail = await repo.findDetailById(5);
  assert.equal(detail.description, 'Deskripsi');
  assert.deepEqual(detail.facilities, ['Kolam']);
  assert.deepEqual(detail.developer, {
    developersId: 2, name: 'PT Asri', description: null, logoKey: 'logo.png', propertyCount: 7,
    phone: null, email: 'a@b.c', isActive: true,
  });

  mock.restoreAll();
  stubModel(Property, { findOne: row({ developerPropertyCount: null, developer: { name: 'X', isActive: 0 } }) });
  stubModel(PropertyFacility, { findAll: [] });
  const sparse = await repo.findDetailById(5);
  assert.equal(sparse.developer.propertyCount, 0);
  assert.equal(sparse.developer.logoKey, null);
  assert.equal(sparse.developer.email, null);
  assert.equal(sparse.description, null);

  mock.restoreAll();
  stubModel(Property, { findOne: null });
  assert.equal(await repo.findDetailById(404), null);
});

test('lockQuota: baris dikunci FOR UPDATE lalu pengajuan disetujui dihitung', async () => {
  const { findOne } = stubModel(Property, { findOne: { propertiesId: 5, unitQuota: 3, status: 'AVAILABLE' } });
  const { count } = stubModel(Application, { count: 3 });
  assert.deepEqual(await repo.lockQuota(5, TX), { status: 'AVAILABLE', unitQuota: 3, approvedCount: 3, unitsRemaining: 0 });
  assert.equal(args(findOne)[0].lock, true);
  assert.deepEqual(args(count)[0].where.status[Op.in], ['APPROVED', 'AKAD_SCHEDULED', 'COMPLETED']);

  mock.restoreAll();
  stubModel(Property, { findOne: { propertiesId: 5 } });
  stubModel(Application, { count: 0 });
  assert.deepEqual(await repo.lockQuota(5), { status: null, unitQuota: null, approvedCount: 0, unitsRemaining: null });

  mock.restoreAll();
  stubModel(Property, { findOne: null });
  assert.equal(await repo.lockQuota(404), null);
});

test('search: default hanya AVAILABLE, urutan terbaru, paging', async () => {
  const { count, findAll } = stubModel(Property, { count: 1, findAll: [row()] });
  const result = await repo.search({}, { page: 2, pageSize: 10 });

  assert.equal(result.total, 1);
  assert.equal(result.items[0].propertiesId, 5);
  const where = args(count)[0].where[Op.and];
  assert.deepEqual(where, [{ status: 'AVAILABLE' }]);
  const options = args(findAll)[0];
  assert.deepEqual(options.order, [['createdAt', 'DESC'], ['propertiesId', 'DESC']]);
  assert.equal(options.offset, 10);
  assert.equal(options.limit, 10);
});

test('search: semua filter dirangkai AND; sort harga; status ALL melewati filter status', async () => {
  const { count, findAll } = stubModel(Property, { count: 0, findAll: [] });
  await repo.search(
    {
      status: 'ALL', activeDeveloperOnly: true, city: ['Bekasi', 'Bogor'], province: 'Jawa Barat',
      minPrice: 0, maxPrice: 900, minBedrooms: 2, type: 'RUMAH', developersId: 2, q: 'asri', sort: '-price',
    },
    { page: 1, pageSize: 20 }
  );
  const where = args(count)[0].where[Op.and];
  assert.equal(where.length, 9);
  assert.match(literalText(where[0]), /d\.is_active = 1/);
  assert.deepEqual(where[3], { price: { [Op.gte]: 0 } });
  assert.deepEqual(where[4], { price: { [Op.lte]: 900 } });
  assert.deepEqual(where[5], { bedrooms: { [Op.gte]: 2 } });
  assert.deepEqual(where[6], { type: { [Op.in]: ['RUMAH'] } });
  assert.deepEqual(where[7], { developersId: 2 });
  assert.equal(where[8][Op.or].length, 3);
  assert.deepEqual(args(findAll)[0].order, [['price', 'DESC'], ['propertiesId', 'DESC']]);

  await repo.search({ status: 'SOLD', sort: 'price', minPrice: null, maxPrice: null, minBedrooms: null }, { page: 1, pageSize: 5 });
  assert.deepEqual(args(count, 1)[0].where[Op.and], [{ status: 'SOLD' }]);
  assert.deepEqual(args(findAll, 1)[0].order, [['price', 'ASC'], ['propertiesId', 'ASC']]);
});

test('locations: kota dengan jumlah properti sebagai angka', async () => {
  const { findAll } = stubModel(Property, { findAll: [{ city: 'Bekasi', province: 'Jawa Barat', propertyCount: '3' }] });
  assert.deepEqual(await repo.locations(), [{ city: 'Bekasi', province: 'Jawa Barat', propertyCount: 3 }]);
  assert.deepEqual(args(findAll)[0].group, ['city']);
});

test('create: nilai opsional jadi null/default, boolean jadi 0/1, fasilitas disimpan', async () => {
  const { create } = stubModel(Property, { create: { propertiesId: 9 } });
  const { bulkCreate } = stubModel(PropertyFacility, { destroy: 0, bulkCreate: [] });
  const id = await repo.create(
    { developersId: 2, name: 'A', price: 1, city: 'C', province: 'P', hasPdamLine: true, hasPhoneLine: false, facilities: ['Kolam'] },
    TX
  );
  assert.equal(id, 9);
  const [values, options] = args(create);
  assert.equal(values.type, 'RUMAH');
  assert.equal(values.status, 'AVAILABLE');
  assert.equal(values.address, null);
  assert.equal(values.hasPdamLine, 1);
  assert.equal(values.hasPhoneLine, 0);
  assert.equal(values.certificateType, null);
  assert.equal(options.transaction, TX.transaction);
  assert.equal(bulkCreate.mock.callCount(), 1);

  await repo.create({
    developersId: 2, name: 'B', price: 1, city: 'C', province: 'P', type: 'APARTEMEN', status: 'INACTIVE',
    address: 'x', area: 'y', description: 'z', bedrooms: 1, bathrooms: 1, landArea: 1, buildingArea: 1,
    unitQuota: 1, latitude: 1, longitude: 1, facilities: [],
  });
  assert.equal(args(create, 1)[0].type, 'APARTEMEN');
  assert.equal(bulkCreate.mock.callCount(), 1);
});

test('update: field wajib null diabaikan, field opsional null dikosongkan, fasilitas diganti', async () => {
  const { update } = stubModel(Property, { update: [1] });
  stubModel(PropertyFacility, { destroy: 0, bulkCreate: [] });
  await repo.update(5, { name: 'Baru', price: null, area: null, hasPdamLine: false, latitude: -6.2, facilities: [] }, TX);

  const [values, options] = args(update);
  assert.equal(values.name, 'Baru');
  assert.equal('price' in values, false);
  assert.equal(values.area, null);
  assert.equal(values.hasPdamLine, 0);
  assert.equal(values.latitude, -6.2);
  assert.equal(literalText(values.updatedAt), 'SYSTIMESTAMP');
  assert.deepEqual(options.where, { propertiesId: 5 });

  await repo.update(5, { status: 'SOLD' });
  assert.equal(PropertyFacility.destroy.mock.callCount(), 1);
});

test('setStatus, findUsage, dan remove', async () => {
  const { update, destroy } = stubModel(Property, { update: [1], destroy: 1 });
  await repo.setStatus(5, 'SOLD', TX);
  assert.equal(args(update)[0].status, 'SOLD');

  let n = 0;
  stubModel(Application, { count: () => [2, 1, 5][n++] });
  stubModel(Simulation, { count: 8 });
  assert.deepEqual(await repo.findUsage(5, TX), { activeApplications: 2, undecidedApplications: 1, applications: 5, simulations: 8 });

  const facilities = stubModel(PropertyFacility, { destroy: 2 });
  await repo.remove(5, TX);
  assert.equal(facilities.destroy.mock.callCount(), 1);
  assert.deepEqual(args(destroy)[0].where, { propertiesId: 5 });
});

test('error Oracle diterjemahkan ke error domain', async () => {
  stubModel(Property, {
    destroy: () => {
      throw Object.assign(new Error('ORA-02292: integrity constraint (FK_X) violated - child record found'), { errorNum: 2292 });
    },
  });
  stubModel(PropertyFacility, { destroy: 0 });
  await assert.rejects(repo.remove(5), (error) => error instanceof ConflictError || error.code === 'CONFLICT' || error.status === 409);
});
