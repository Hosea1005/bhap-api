import test from 'node:test';
import assert from 'node:assert/strict';

import PropertyService from '../../src/services/propertyService.js';
import PropertyImageService from '../../src/services/propertyImageService.js';
import NotificationService from '../../src/services/notificationService.js';
import DeveloperService from '../../src/services/developerService.js';
import RateService from '../../src/services/rateService.js';
import BranchService from '../../src/services/branchService.js';
import DeviceService from '../../src/services/deviceService.js';
import ApplicationService from '../../src/services/applicationService.js';
import { staticParameters } from '../../src/services/simulationParameterService.js';
import User from '../../src/models/User.js';
import { createProperty, updateProperty } from '../../src/validators/property.schemas.js';
import { deviceTokenParams } from '../../src/validators/device.schemas.js';

/** Perilaku yang ditambahkan untuk API Handoff (F, D, E, G, N). */

const unitOfWork = { run: (work) => work({}) };
const user = (role, appUsersId = 1) => new User({ appUsersId, name: 'x', email: 'x@y.z', role });

const property = (overrides = {}) => ({
  propertiesId: 1,
  price: 850_000_000,
  status: 'AVAILABLE',
  developersId: 1,
  developer: {
    developersId: 1,
    name: 'Asri Land',
    description: 'Pengembang contoh.',
    logoKey: null,
    propertyCount: 7,
    phone: '081200000000',
    email: 'marketing@asriland.example',
  },
  ...overrides,
});

function propertyService(detail = property(), rate = { interestRate: 7.5, isActive: true }) {
  return new PropertyService({
    properties: {
      search: async () => ({ items: [property()], total: 1 }),
      findDetailById: async () => detail,
    },
    propertyImages: { listByProperty: async () => [] },
    rates: { findById: async () => rate },
    parameters: staticParameters(),
  });
}

test('F1/F2: monthlyInstallmentFrom memakai asumsi pratinjau G4 (DP 20%, 240 bulan)', async () => {
  const service = propertyService();
  const { items } = await service.searchProperties({ page: {} });
  // Contoh handoff: Griya Asri Tipe 45, 850 juta, bunga 7,5% -> 5.478.034.
  assert.equal(items[0].monthlyInstallmentFrom, 5_478_034);
  assert.equal((await service.getPropertyDetail({ id: 1 })).monthlyInstallmentFrom, 5_478_034);
});

test('F1: produk bunga pratinjau nonaktif membuat monthlyInstallmentFrom null', async () => {
  const service = propertyService(property(), { interestRate: 7.5, isActive: false });
  const { items } = await service.searchProperties({ page: {} });
  assert.equal(items[0].monthlyInstallmentFrom, null);
});

test('F2: kontak developer hanya untuk STAFF/ADMIN; INACTIVE 404 untuk publik', async () => {
  const publicView = await propertyService().getPropertyDetail({ id: 1 });
  assert.deepEqual(publicView.developer, {
    developersId: 1, name: 'Asri Land', description: 'Pengembang contoh.', logoKey: null, propertyCount: 7,
  });
  const adminView = await propertyService().getPropertyDetail({ id: 1, actor: user('ADMIN') });
  assert.equal(adminView.developer.phone, '081200000000');

  const hidden = propertyService(property({ status: 'INACTIVE' }));
  await assert.rejects(hidden.getPropertyDetail({ id: 1 }), { code: 'NOT_FOUND' });
  await assert.rejects(hidden.getPropertyDetail({ id: 1, actor: user('NASABAH') }), { code: 'NOT_FOUND' });
  assert.equal((await hidden.getPropertyDetail({ id: 1, actor: user('ADMIN') })).status, 'INACTIVE');
});

test('F5: perubahan properti dicatat di audit per field', async () => {
  const audit = [];
  let current = { propertiesId: 1, price: 850_000_000, status: 'AVAILABLE', developersId: 1 };
  const service = new PropertyService({
    properties: {
      findForAudit: async () => current,
      update: async (id, patch) => (current = { ...current, ...patch }),
      findDetailById: async () => property(current),
    },
    developers: {},
    propertyImages: { listByProperty: async () => [] },
    auditLogs: { createMany: async (entries, meta) => audit.push(...entries.map((e) => ({ ...e, ...meta }))) },
    unitOfWork,
  });
  const result = await service.updateProperty({ id: 1, price: 790_000_000, actor: user('ADMIN', 9) });
  assert.equal(result.price, 790_000_000);
  assert.deepEqual(audit, [
    {
      entityType: 'PROPERTY',
      entityId: 1,
      field: 'price',
      oldValue: 850_000_000,
      newValue: 790_000_000,
      changedBy: 9,
      reason: undefined,
    },
  ]);
});

function imageService(images) {
  const log = [];
  const service = new PropertyImageService({
    properties: { findById: async () => ({ propertiesId: 3 }) },
    propertyImages: {
      findById: async (id) => images.find((image) => image.propertyImagesId === id),
      listByProperty: async () => images,
      remove: async (id) => log.push(`hapus ${id}`),
      setPrimary: async (id) => log.push(`utama ${id}`),
      clearPrimary: async () => log.push('turunkan utama'),
      create: async (data) => (log.push(`buat utama=${data.isPrimary} urutan=${data.sortOrder}`), data),
    },
    fileStorage: {
      save: async () => ({ storageKey: 'k.png' }),
      remove: async (key) => log.push(`berkas ${key}`),
    },
    unitOfWork,
  });
  return { service, log };
}

test('F9: menghapus foto utama menaikkan foto berikutnya', async () => {
  const { service, log } = imageService([
    { propertyImagesId: 1, propertiesId: 3, url: 'a.png', isPrimary: true, sortOrder: 1 },
    { propertyImagesId: 2, propertiesId: 3, url: 'b.png', isPrimary: false, sortOrder: 2 },
  ]);
  await service.removePropertyImage({ propertiesId: 3, imageId: 1 });
  assert.deepEqual(log, ['hapus 1', 'utama 2', 'berkas a.png']);
});

test('F7: foto pertama otomatis utama; foto berikutnya di urutan terakhir', async () => {
  const first = imageService([]);
  await first.service.addPropertyImage({ propertiesId: 3, file: { buffer: Buffer.alloc(1), extension: '.png' } });
  assert.deepEqual(first.log, ['turunkan utama', 'buat utama=true urutan=1']);

  const next = imageService([{ propertyImagesId: 1, propertiesId: 3, isPrimary: true, sortOrder: 4 }]);
  await next.service.addPropertyImage({ propertiesId: 3, file: { buffer: Buffer.alloc(1), extension: '.png' } });
  assert.deepEqual(next.log, ['buat utama=false urutan=5']);
});

test('N2: notifikasi milik orang lain dijawab 404', async () => {
  const seen = [];
  const service = new NotificationService({
    inboxNotifications: {
      markRead: async (id, owner) => (seen.push([id, owner]), owner === 7 ? 1 : 0),
      countUnread: async () => 3,
    },
  });
  await service.markRead({ actor: user('NASABAH', 7), id: 5 });
  await assert.rejects(service.markRead({ actor: user('NASABAH', 8), id: 5 }), { code: 'NOT_FOUND' });
  assert.deepEqual(seen, [[5, 7], [5, 8]]);
  assert.deepEqual(await service.countUnread({ actor: user('NASABAH', 7) }), { count: 3 });
});

test('E1: publik menerima daftar ringkas; STAFF/ADMIN data lengkap', async () => {
  const service = new DeveloperService({
    developers: {
      listPublic: async () => [{ developersId: 1, name: 'Asri Land', propertyCount: 7 }],
      list: async () => ({ items: ['lengkap'], total: 1 }),
    },
  });
  assert.equal((await service.listDevelopers({ page: {} })).public, true);
  assert.equal((await service.listDevelopers({ page: {}, actor: user('NASABAH') })).public, true);
  assert.deepEqual((await service.listDevelopers({ page: {}, actor: user('STAFF') })).items, ['lengkap']);
});

test('E2: nama developer kembar ditolak 409 DUPLICATE', async () => {
  const service = new DeveloperService({
    developers: { findByName: async () => ({ developersId: 4 }), create: async () => assert.fail('tidak boleh dibuat') },
  });
  await assert.rejects(service.createDeveloper({ name: 'Asri Land' }), { code: 'DUPLICATE' });
});

test('G3: hanya field yang berubah dicatat di audit', async () => {
  const audit = [];
  const before = { ratesId: 1, rateName: 'KPR Fixed 5 Tahun', interestRate: 7.5, minTenorMonths: 60, maxTenorMonths: 300 };
  const service = new RateService({
    rates: {
      findById: async () => before,
      update: async (id, patch) => ({ ...before, ...patch }),
    },
    auditLogs: { createMany: async (entries) => audit.push(...entries) },
    unitOfWork,
  });
  await service.updateRate({ id: 1, interestRate: 7.75, rateName: 'KPR Fixed 5 Tahun', actor: user('ADMIN') });
  assert.deepEqual(audit.map((e) => [e.field, e.oldValue, e.newValue]), [['interestRate', 7.5, 7.75]]);
});

test('D1: includeInactive hanya berlaku untuk ADMIN', async () => {
  const seen = [];
  const service = new BranchService({ branches: { list: async (f) => (seen.push(f.includeInactive), []) } });
  await service.listBranches({ includeInactive: true });
  await service.listBranches({ includeInactive: true, actor: user('STAFF') });
  await service.listBranches({ includeInactive: true, actor: user('ADMIN') });
  assert.deepEqual(seen, [false, false, true]);
});

test('F2: STAFF juga boleh membuka properti INACTIVE', async () => {
  const service = propertyService(property({ status: 'INACTIVE' }));
  await assert.rejects(service.getPropertyDetail({ id: 1 }), { code: 'NOT_FOUND' });
  await assert.rejects(service.getPropertyDetail({ id: 1, actor: user('NASABAH') }), { code: 'NOT_FOUND' });
  const staffView = await service.getPropertyDetail({ id: 1, actor: user('STAFF') });
  assert.equal(staffView.status, 'INACTIVE');
});

test('N5: daftar perangkat memakai pengguna dari token dan mengembalikan bentuk handoff', async () => {
  const calls = [];
  const service = new DeviceService({
    devices: {
      upsert: async (input) => {
        calls.push(input);
        return { devicesId: 1, appUsersId: input.appUsersId, platform: input.platform, registeredAt: '2026-12-08T02:00:00.000Z' };
      },
    },
  });
  const result = await service.registerDevice({ actor: user('NASABAH', 9), pushToken: 'tok-1', platform: 'android' });
  assert.deepEqual(calls, [{ appUsersId: 9, pushToken: 'tok-1', platform: 'android' }]);
  assert.deepEqual(result, { devicesId: 1, platform: 'android', registeredAt: '2026-12-08T02:00:00.000Z' });
});

/** Fake gry_app_confirmations; "jam database" dikendalikan lewat dbNow. */
function confirmationStore() {
  const rows = new Map();
  const store = {
    dbNow: 0,
    rows,
    async create({ confirmationId, applicationsId, channel, status, ttlSeconds }) {
      rows.set(confirmationId, {
        confirmationId, applicationsId, channel, status,
        createdAt: store.dbNow, expiresAt: store.dbNow + ttlSeconds * 1000,
        decidedAt: status === 'PENDING' ? null : store.dbNow,
      });
      return { ...rows.get(confirmationId) };
    },
    async findById(id) {
      return rows.has(id) ? { ...rows.get(id) } : null;
    },
    async expireDue(applicationsId) {
      for (const r of rows.values()) {
        if (r.applicationsId === applicationsId && r.status === 'PENDING' && r.expiresAt <= store.dbNow) {
          Object.assign(r, { status: 'EXPIRED', decidedAt: r.expiresAt });
        }
      }
    },
    async approvePending(applicationsId) {
      for (const r of rows.values()) {
        if (r.applicationsId === applicationsId && r.status === 'PENDING' && r.expiresAt > store.dbNow) {
          Object.assign(r, { status: 'APPROVED', decidedAt: store.dbNow });
        }
      }
    },
  };
  return store;
}

function confirmationService(store, { final = false } = {}) {
  let clock = 1_000;
  return new ApplicationService({
    applications: {
      findById: async (id) => ({ applicationsId: id, status: final ? 'APPROVED' : 'UNDER_REVIEW', isOwnedBy: (u) => u === 1, isFinal: () => final, isDecided: () => final }),
    },
    confirmations: store,
    unitOfWork,
    now: () => clock++,
  });
}

test('I4/I5: push tetap PENDING (tanpa persetujuan otomatis) sampai PIN di aplikasi menyetujuinya', async () => {
  const store = confirmationStore();
  const service = confirmationService(store);
  const actor = user('NASABAH', 1);

  const push = await service.requestConfirmation({ actor, id: 7, channel: 'WONDR_PUSH' });
  assert.equal(push.status, 'PENDING');

  store.dbNow += 60_000; // satu menit kemudian: belum disetujui siapa pun
  let polled = await service.getConfirmation({ actor, id: 7, confirmationId: push.confirmationId });
  assert.equal(polled.status, 'PENDING');

  const pin = await service.requestConfirmation({ actor, id: 7, channel: 'WONDR_PIN', wondrConfirmationToken: 'wt-1' });
  assert.equal(pin.status, 'APPROVED');
  polled = await service.getConfirmation({ actor, id: 7, confirmationId: push.confirmationId });
  assert.equal(polled.status, 'APPROVED');
  assert.notEqual(polled.decidedAt, null);
});

test('I5: PENDING lewat expiresAt menjadi EXPIRED; I4 ditolak bila pengajuan final; bukan pemilik 404', async () => {
  const store = confirmationStore();
  const actor = user('NASABAH', 1);
  const service = confirmationService(store);
  const push = await service.requestConfirmation({ actor, id: 7, channel: 'WONDR_PUSH' });
  store.dbNow += 121_000;
  assert.equal((await service.getConfirmation({ actor, id: 7, confirmationId: push.confirmationId })).status, 'EXPIRED');

  await assert.rejects(
    confirmationService(confirmationStore(), { final: true }).requestConfirmation({ actor, id: 7, channel: 'WONDR_PUSH' }),
    { code: 'INVALID_STATE_TRANSITION' }
  );
  await assert.rejects(
    service.getConfirmation({ actor: user('NASABAH', 2), id: 7, confirmationId: push.confirmationId }),
    { code: 'NOT_FOUND' }
  );
});

test('F2: informasi properti dan fasilitas diteruskan ke detail', async () => {
  const info = {
    clusterTower: 'KOMERSIL',
    blockFloor: 'AA',
    address: 'Jl. Anak Air',
    type: 'RUMAH',
    electricityWatt: 1300,
    hasPdamLine: true,
    hasPhoneLine: false,
    certificateType: 'SHGB',
    subsidyStatus: 'NON_SUBSIDI',
    facilities: ['Jalur Listrik', 'Jalur PDAM', 'Ruang Keluarga'],
  };
  const detail = await propertyService(property(info)).getPropertyDetail({ id: 1 });
  for (const [key, value] of Object.entries(info)) assert.deepEqual(detail[key], value, key);
});

test('F4/F5: validasi informasi properti dan fasilitas', () => {
  const base = {
    name: 'Rumah Uji',
    developersId: 1,
    price: 500_000_000,
    city: 'Bekasi',
    province: 'Jawa Barat',
    address: 'Jl. Anak Air',
    bedrooms: 2,
    bathrooms: 1,
    landArea: 72,
    buildingArea: 36,
    type: 'RUMAH',
  };
  // Tanpa field baru tetap sah (klien lama).
  assert.equal(createProperty.safeParse(base).success, true);

  const full = createProperty.parse({
    ...base,
    clusterTower: ' KOMERSIL ',
    electricityWatt: '1300',
    hasPdamLine: true,
    certificateType: 'SHGB',
    subsidyStatus: 'NON_SUBSIDI',
    facilities: ['Jalur Listrik', 'Ruang Keluarga'],
  });
  assert.equal(full.clusterTower, 'KOMERSIL');
  assert.equal(full.electricityWatt, 1300);

  assert.equal(updateProperty.safeParse({ certificateType: 'GIRIK' }).success, false);
  assert.equal(updateProperty.safeParse({ subsidyStatus: 'Non Subsidi' }).success, false);
  assert.equal(updateProperty.safeParse({ hasPhoneLine: 'Ada' }).success, false);
  assert.equal(updateProperty.safeParse({ facilities: [] }).success, true);
  const duplicate = updateProperty.safeParse({ facilities: ['Jalur PDAM', 'jalur pdam'] });
  assert.equal(duplicate.success, false);
  assert.deepEqual(duplicate.error.issues[0].path, ['facilities', 1]);
});

test('F5: perubahan fasilitas dan informasi properti masuk audit', async () => {
  const audit = [];
  let current = { propertiesId: 1, hasPdamLine: null, facilities: 'Jalur Listrik' };
  const service = new PropertyService({
    properties: {
      findForAudit: async () => current,
      update: async (id, patch) =>
        (current = { ...current, ...patch, facilities: patch.facilities?.join(', ') ?? current.facilities }),
      findDetailById: async () => property(),
    },
    developers: {},
    propertyImages: { listByProperty: async () => [] },
    auditLogs: { createMany: async (entries) => audit.push(...entries) },
    unitOfWork,
  });
  await service.updateProperty({
    id: 1,
    hasPdamLine: true,
    facilities: ['Jalur Listrik', 'Jalur PDAM'],
    actor: user('ADMIN', 9),
  });
  assert.deepEqual(
    audit.map(({ field, oldValue, newValue }) => [field, oldValue, newValue]),
    [
      ['hasPdamLine', null, true],
      ['facilities', 'Jalur Listrik', 'Jalur Listrik, Jalur PDAM'],
    ]
  );
});

test('N6: logout menghapus token milik sendiri saja, selalu tanpa error', async () => {
  const removed = [];
  const service = new DeviceService({ devices: { remove: async (input) => (removed.push(input), 0) } });
  await service.unregisterDevice({ actor: user('NASABAH', 9), pushToken: 'tok-orang-lain' });
  assert.deepEqual(removed, [{ appUsersId: 9, pushToken: 'tok-orang-lain' }]);
});

test('N6: token di path divalidasi seperti N5', () => {
  assert.equal(deviceTokenParams.safeParse({ pushToken: 'abc:APA91b-_x' }).success, true);
  assert.equal(deviceTokenParams.safeParse({ pushToken: ' ' }).success, false);
  assert.equal(deviceTokenParams.safeParse({ pushToken: 'x'.repeat(513) }).success, false);
});
