import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import PropertyService from '../../src/services/propertyService.js';
import PropertyImageService from '../../src/services/propertyImageService.js';
import DeveloperService from '../../src/services/developerService.js';
import BranchService from '../../src/services/branchService.js';
import { staticParameters } from '../../src/services/simulationParameterService.js';
import { simulate } from '../../src/rules/annuity.js';
import User from '../../src/models/User.js';
import logger from '../../src/utils/logger.js';

const admin = new User({ appUsersId: 1, role: 'ADMIN' });
const staff = new User({ appUsersId: 2, role: 'STAFF', branchesId: 1 });
const nasabah = new User({ appUsersId: 7, role: 'NASABAH' });
const unitOfWork = { run: async (work) => work({ id: 'tx' }) };
const notFound = (e) => e.code === 'NOT_FOUND';

// ---- PropertyService ----------------------------------------------------------------

const DETAIL = { propertiesId: 3, price: 500_000_000, status: 'AVAILABLE', developer: { developersId: 2, name: 'PT Asri', isActive: true, phone: '021', email: 'a@b' } };

function propertyService({ detail = DETAIL, developer = { developersId: 2 }, before = { propertiesId: 3, status: 'AVAILABLE', developersId: 2, price: 1 }, usage = { activeApplications: 0, applications: 0, simulations: 0 }, rate, rates = true, previewRatesId } = {}) {
  const calls = [];
  const svc = new PropertyService({
    properties: {
      locations: async () => [{ city: 'Bekasi' }],
      findDetailById: async () => detail,
      create: async () => 9,
      findForAudit: async () => before,
      update: async (...a) => calls.push(['update', ...a]),
      findById: async () => before,
      setStatus: async (...a) => calls.push(['setStatus', a[1]]),
      findUsage: async () => usage,
      remove: async () => calls.push(['remove']),
    },
    propertyImages: { listByProperty: async () => [{ url: 'a.jpg' }, { url: 'b.jpg' }], removeByProperty: async () => calls.push(['removeImages']) },
    developers: { findById: async () => developer },
    rates: rates ? { findById: async () => rate } : undefined,
    parameters: staticParameters(previewRatesId === undefined ? {} : { previewRatesId }),
    auditLogs: { createMany: async (entries) => calls.push(['audit', entries.map((e) => e.field)]) },
    fileStorage: { remove: mock.fn(async (url) => { if (url === 'b.jpg') throw new Error('sudah hilang'); }) },
    unitOfWork,
  });
  return { svc, calls };
}

test('properti: lokasi, detail tersembunyi untuk nasabah, kontak developer hanya untuk petugas', async () => {
  assert.deepEqual(await propertyService().svc.listLocations(), [{ city: 'Bekasi' }]);
  const forApplicant = await propertyService().svc.getPropertyDetail({ id: 3, actor: nasabah });
  assert.equal('phone' in forApplicant.developer, false);
  assert.equal(forApplicant.monthlyInstallmentFrom, null, 'tanpa produk bunga pratinjau: tidak ada estimasi');
  const forStaff = await propertyService().svc.getPropertyDetail({ id: 3, actor: staff });
  assert.equal(forStaff.developer.phone, '021');

  const inactive = propertyService({ detail: { ...DETAIL, status: 'INACTIVE' } }).svc;
  await assert.rejects(inactive.getPropertyDetail({ id: 3, actor: nasabah }), notFound);
  await assert.rejects(inactive.getPropertyDetail({ id: 3 }), notFound);
  assert.ok(await inactive.getPropertyDetail({ id: 3, actor: admin }));
  await assert.rejects(propertyService({ detail: { ...DETAIL, developer: { isActive: false } } }).svc.getPropertyDetail({ id: 3, actor: nasabah }), notFound);
  await assert.rejects(propertyService({ detail: null }).svc.getPropertyDetail({ id: 3, actor: admin }), notFound);
});

test('properti: estimasi cicilan pratinjau hanya bila produk bunga aktif & berlaku', async () => {
  const active = { ratesId: 1, isActive: true, interestRate: 7.5, effectiveDate: null };
  const priced = await propertyService({ rate: active }).svc.getPropertyDetail({ id: 3, actor: nasabah });
  assert.equal(priced.monthlyInstallmentFrom, simulate({ propertyPrice: 500_000_000, dpPercentage: 20, tenorMonths: 240, annualRatePercent: 7.5 }).monthlyInstallment);
  for (const opts of [{ rate: null }, { rate: { ...active, isActive: false } }, { rate: { ...active, effectiveDate: '2999-01-01' } }, { rates: false }, { previewRatesId: null, rate: active }]) {
    const plain = await propertyService(opts).svc.getPropertyDetail({ id: 3, actor: nasabah });
    assert.equal(plain.monthlyInstallmentFrom, null, JSON.stringify(opts));
  }
  const free = await propertyService({ rate: active, detail: { ...DETAIL, price: 0 } }).svc.getPropertyDetail({ id: 3, actor: nasabah });
  assert.equal(free.monthlyInstallmentFrom, null, 'harga 0 tidak dihitung');
});

test('properti: buat dengan developer wajib ada; audit semua field', async () => {
  await assert.rejects(propertyService({ developer: null }).svc.createProperty({ actor: admin, developersId: 99, name: 'X' }), /Developer tidak ditemukan/);
  const { svc, calls } = propertyService();
  const created = await svc.createProperty({ actor: admin, developersId: 2, name: 'Griya', price: 1 });
  assert.equal(created.developer.phone, '021', 'admin mendapat kontak developer');
  assert.ok(calls.some(([kind]) => kind === 'audit'));
});

test('properti: ubah memeriksa developer baru dan perubahan status', async () => {
  await assert.rejects(propertyService({ before: null }).svc.updateProperty({ id: 3, actor: admin, name: 'X' }), notFound);
  await assert.rejects(propertyService({ developer: null }).svc.updateProperty({ id: 3, actor: admin, developersId: 5 }), /Developer tidak ditemukan/);
  await assert.rejects(propertyService({ usage: { activeApplications: 2 } }).svc.updateProperty({ id: 3, actor: admin, status: 'INACTIVE' }),
    (e) => e.code === 'BUSINESS_RULE_VIOLATED' && /dinonaktifkan/.test(e.message));
  await assert.rejects(propertyService({ usage: { activeApplications: 3, undecidedApplications: 1 } }).svc.updateProperty({ id: 3, actor: admin, status: 'SOLD' }), /ditandai terjual/);

  const sold = propertyService({ usage: { activeApplications: 2, undecidedApplications: 0 } });
  await sold.svc.updateProperty({ id: 3, actor: admin, status: 'SOLD', developersId: '2', name: 'Baru' });
  assert.deepEqual(sold.calls[0], ['update', 3, { status: 'SOLD', developersId: '2', name: 'Baru' }, { id: 'tx' }],
    'yang sudah diputus tidak menghalangi tandai terjual; developer sama tidak dicek ulang');
  const same = propertyService();
  await same.svc.updateProperty({ id: 3, actor: admin, status: 'AVAILABLE' });
  await propertyService({ usage: { activeApplications: 0 } }).svc.updateProperty({ id: 3, actor: admin, status: 'SOLD' });
});

test('properti: set status (sama = tanpa cek), properti hilang', async () => {
  await assert.rejects(propertyService({ before: null }).svc.setPropertyStatus({ id: 3, status: 'SOLD', actor: admin }), notFound);
  const { svc, calls } = propertyService();
  await svc.setPropertyStatus({ id: 3, status: 'AVAILABLE', actor: admin });
  assert.deepEqual(calls[0], ['setStatus', 'AVAILABLE']);
  await svc.setPropertyStatus({ id: 3, status: 'INACTIVE', actor: admin });
});

test('properti: hapus permanen hanya bila tanpa riwayat; berkas foto dibersihkan sebisanya', async () => {
  await assert.rejects(propertyService({ before: null }).svc.deleteProperty({ id: 3, actor: admin }), notFound);
  await assert.rejects(propertyService({ usage: { activeApplications: 1 } }).svc.deleteProperty({ id: 3, actor: admin }), /tidak bisa dihapus/);

  const soft = propertyService({ usage: { activeApplications: 0, applications: 2, simulations: 0 } });
  assert.deepEqual(await soft.svc.deleteProperty({ id: 3, actor: admin }), { propertiesId: 3, deleted: false, status: 'INACTIVE' });
  const softSim = propertyService({ usage: { activeApplications: 0, applications: 0, simulations: 1 } });
  assert.equal((await softSim.svc.deleteProperty({ id: 3, actor: admin })).deleted, false);

  const hard = propertyService();
  assert.deepEqual(await hard.svc.deleteProperty({ id: 3, actor: admin }), { propertiesId: 3, deleted: true, status: null });
  assert.deepEqual(hard.calls.map(([k]) => k), ['removeImages', 'remove']);
});

// ---- PropertyImageService -----------------------------------------------------------

function imageService({ property = { propertiesId: 3 }, images = [], image = { propertyImagesId: 4, propertiesId: 3, url: 'a.jpg', isPrimary: false } } = {}) {
  const calls = [];
  const svc = new PropertyImageService({
    properties: { findById: async () => property },
    propertyImages: {
      listByProperty: async () => images,
      clearPrimary: async () => calls.push('clear'),
      create: async (data) => { calls.push(['create', data]); return data; },
      findById: async () => image,
      setPrimary: async (id) => { calls.push(['primary', id]); return { propertyImagesId: id }; },
      remove: async (id) => calls.push(['remove', id]),
    },
    fileStorage: { save: async () => ({ storageKey: 'p.jpg' }), remove: async (url) => calls.push(['file', url]), readStream: async (url) => `stream:${url}` },
    unitOfWork,
  });
  return { svc, calls };
}

test('foto properti: daftar, foto pertama otomatis utama, urutan default setelah yang terakhir', async () => {
  await assert.rejects(imageService({ property: null }).svc.listPropertyImages({ propertiesId: 3 }), notFound);
  assert.deepEqual(await imageService({ images: [1] }).svc.listPropertyImages({ propertiesId: 3 }), [1]);
  await assert.rejects(imageService({ property: null }).svc.addPropertyImage({ propertiesId: 3, file: {} }), notFound);

  const first = imageService();
  await first.svc.addPropertyImage({ propertiesId: 3, file: { buffer: Buffer.from('x'), extension: '.jpg' } });
  assert.deepEqual(first.calls, ['clear', ['create', { propertiesId: 3, url: 'p.jpg', isPrimary: true, sortOrder: 1 }]]);

  const next = imageService({ images: [{ sortOrder: 2 }, { sortOrder: null }] });
  await next.svc.addPropertyImage({ propertiesId: 3, file: {} });
  assert.deepEqual(next.calls, [['create', { propertiesId: 3, url: 'p.jpg', isPrimary: false, sortOrder: 3 }]]);
  const explicit = imageService({ images: [{ sortOrder: 2 }] });
  await explicit.svc.addPropertyImage({ propertiesId: 3, file: {}, isPrimary: true, sortOrder: 0 });
  assert.deepEqual(explicit.calls[1][1].sortOrder, 0);
});

test('foto properti: set utama, hapus (utama dipindah ke foto lain), unduh; foto milik properti lain = 404', async () => {
  for (const image of [null, { propertiesId: 9 }]) {
    const { svc } = imageService({ image });
    await assert.rejects(svc.setPrimaryImage({ propertiesId: 3, imageId: 4 }), /Foto properti tidak ditemukan/);
    await assert.rejects(svc.removePropertyImage({ propertiesId: 3, imageId: 4 }), /Foto properti tidak ditemukan/);
    await assert.rejects(svc.getPropertyImageFile({ propertiesId: 3, imageId: 4 }), /Foto properti tidak ditemukan/);
  }
  const primary = imageService();
  assert.deepEqual(await primary.svc.setPrimaryImage({ propertiesId: '3', imageId: 4 }), { propertyImagesId: 4 });
  assert.deepEqual(primary.calls, ['clear', ['primary', 4]]);

  const removePrimary = imageService({ image: { propertyImagesId: 4, propertiesId: 3, url: 'a.jpg', isPrimary: true }, images: [{ propertyImagesId: 4 }, { propertyImagesId: 5 }] });
  await removePrimary.svc.removePropertyImage({ propertiesId: 3, imageId: 4 });
  assert.deepEqual(removePrimary.calls, [['remove', 4], ['primary', 5], ['file', 'a.jpg']]);
  const removeLast = imageService({ image: { propertyImagesId: 4, propertiesId: 3, url: 'a.jpg', isPrimary: true }, images: [{ propertyImagesId: 4 }] });
  await removeLast.svc.removePropertyImage({ propertiesId: 3, imageId: 4 });
  assert.deepEqual(removeLast.calls, [['remove', 4], ['file', 'a.jpg']]);
  const removeOther = imageService();
  await removeOther.svc.removePropertyImage({ propertiesId: 3, imageId: 4 });
  assert.deepEqual(removeOther.calls, [['remove', 4], ['file', 'a.jpg']]);

  assert.deepEqual(await imageService().svc.getPropertyImageFile({ propertiesId: 3, imageId: 4 }), { stream: 'stream:a.jpg', storageKey: 'a.jpg' });
});

// ---- DeveloperService ---------------------------------------------------------------

function developerService({ found = { developersId: 2, logoKey: 'lama.png' }, byName = null, updateFails = false, removeFails = false } = {}) {
  const calls = [];
  const svc = new DeveloperService({
    developers: {
      listPublic: async () => [{ developersId: 2 }], list: async () => ({ items: [], total: 0 }),
      findById: async () => found, findByName: async () => byName,
      create: async (data) => ({ developersId: 9, ...data }),
      update: async (id, patch) => { if (updateFails) throw new Error('ORA-00001'); calls.push(['update', patch]); return { developersId: id, ...patch }; },
    },
    fileStorage: {
      save: async () => ({ storageKey: 'baru.png' }),
      remove: async (key) => { calls.push(['remove', key]); if (removeFails) throw new Error('storage putus'); },
      readStream: async (key) => `stream:${key}`,
    },
  });
  return { svc, calls };
}

test('developer: nama unik saat buat/ubah (boleh sama dengan dirinya sendiri)', async () => {
  await assert.rejects(developerService({ byName: { developersId: 3 } }).svc.createDeveloper({ name: 'PT Asri' }), (e) => e.code === 'DUPLICATE');
  assert.equal((await developerService().svc.createDeveloper({ name: 'PT Baru' })).developersId, 9);
  await assert.rejects(developerService({ found: null }).svc.updateDeveloper({ id: 2, name: 'X' }), notFound);
  await assert.rejects(developerService({ byName: { developersId: 3 } }).svc.updateDeveloper({ id: 2, name: 'PT Asri' }), (e) => e.code === 'DUPLICATE');
  assert.equal((await developerService({ byName: { developersId: '2' } }).svc.updateDeveloper({ id: 2, name: 'PT Asri' })).name, 'PT Asri');
  assert.equal((await developerService().svc.updateDeveloper({ id: 2, phone: '021' })).phone, '021');
});

test('developer: ganti logo menghapus logo lama; gagal simpan DB menghapus berkas baru', async () => {
  const replace = developerService();
  await replace.svc.setLogo({ id: 2, file: { buffer: Buffer.from('x'), extension: '.png' } });
  assert.deepEqual(replace.calls, [['update', { logoKey: 'baru.png' }], ['remove', 'lama.png']]);

  const first = developerService({ found: { developersId: 2, logoKey: null } });
  await first.svc.setLogo({ id: 2, file: {} });
  assert.deepEqual(first.calls, [['update', { logoKey: 'baru.png' }]]);

  const failing = developerService({ updateFails: true });
  await assert.rejects(failing.svc.setLogo({ id: 2, file: {} }), /ORA-00001/);
  assert.deepEqual(failing.calls, [['remove', 'baru.png']]);
});

test('developer: hapus logo (tanpa logo = no-op; gagal hapus berkas hanya dicatat) dan unduh logo', async () => {
  const none = developerService({ found: { developersId: 2, logoKey: null } });
  await none.svc.removeLogo({ id: 2 });
  assert.deepEqual(none.calls, []);
  await assert.rejects(none.svc.getLogoFile({ id: 2 }), /Logo developer tidak ditemukan/);

  const warn = mock.method(logger, 'warn', () => {});
  const flaky = developerService({ removeFails: true });
  await flaky.svc.removeLogo({ id: 2 });
  assert.deepEqual(flaky.calls, [['update', { logoKey: null }], ['remove', 'lama.png']]);
  assert.equal(warn.mock.callCount(), 1);
  mock.restoreAll();

  assert.deepEqual(await developerService().svc.getLogoFile({ id: 2 }), { stream: 'stream:lama.png', storageKey: 'lama.png' });
  await assert.rejects(developerService({ found: null }).svc.getLogoFile({ id: 2 }), notFound);
});

// ---- BranchService ------------------------------------------------------------------

test('cabang: buat dan ubah (cabang hilang = 404)', async () => {
  const branches = { create: async (data) => ({ branchesId: 9, ...data }), findById: async (id) => (id === 404 ? null : { branchesId: id }), update: async (id, patch) => ({ branchesId: id, ...patch }) };
  const svc = new BranchService({ branches });
  assert.equal((await svc.createBranch({ name: 'KC Baru' })).branchesId, 9);
  assert.deepEqual(await svc.updateBranch({ id: 3, name: 'KC Ubah' }), { branchesId: 3, name: 'KC Ubah' });
  await assert.rejects(svc.updateBranch({ id: 404, name: 'x' }), notFound);
});

test('cabang: jarak dari properti tanpa repositori properti diabaikan', async () => {
  const list = mock.fn(async () => []);
  await new BranchService({ branches: { list } }).listBranches({ propertiesId: 3 });
  assert.equal(list.mock.calls[0].arguments[0].limit, 100);
});
