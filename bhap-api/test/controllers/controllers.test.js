import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough, Readable } from 'node:stream';

import { createControllers } from '../../src/controllers/index.js';
import * as S from '../../src/validators/simulation.schemas.js';

/**
 * Controller hanya menerjemahkan HTTP <-> service. Service diganti perekam yang
 * mengembalikan satu nilai "serba bisa" (cukup untuk semua presenter), lalu
 * setiap handler dipanggil dengan req/res tiruan.
 */
function recordingServices(overrides = {}) {
  const calls = [];
  const universal = () => Object.assign([{ propertiesId: 3, propertyImagesId: 4 }], {
    items: [{ developersId: 2, logoKey: 'logo.png', propertiesId: 3, propertyImagesId: 4 }], total: 1, public: false,
    developersId: 2, logoKey: null, propertiesId: 3, propertyImagesId: 4, isPrimary: 1, sortOrder: 2, images: [],
    stream: Readable.from([Buffer.from('isi')]), storageKey: 'gambar.png', mimeType: 'application/pdf', fileName: 'SPK-1.pdf',
  });
  const service = (name) => new Proxy({}, {
    get: (_, method) => overrides[`${name}.${String(method)}`] ?? (async (input) => {
      calls.push({ name: `${name}.${String(method)}`, input });
      return universal();
    }),
  });
  return { services: new Proxy({}, { get: (_, name) => service(String(name)) }), calls };
}

function fakeRes() {
  const res = new PassThrough();
  Object.assign(res, {
    statusCode: 200, headers: {}, body: undefined, ended: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end(...args) { this.ended = true; return PassThrough.prototype.end.apply(this, args); },
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    type(ext) { this.headers['content-type'] = ext; return this; },
  });
  return res;
}

const req = (extra = {}) => ({
  user: { appUsersId: 7, role: 'STAFF' }, params: { id: '12', docId: '21', imageId: '4', pushToken: 'tok' },
  body: { docType: 'KTP', nik: '3201', reason: 'r', dsrLimitPercent: 35, action: 'APPROVE', notes: 'n' },
  query: { page: '2', pageSize: '5' }, baseUrl: '/api/v1', uploadedFile: { buffer: Buffer.from('x') }, ...extra,
});

test('semua handler controller memanggil service-nya dan menulis respons', async () => {
  const { services, calls } = recordingServices();
  const controllers = createControllers(services);
  let handlers = 0;
  for (const [name, controller] of Object.entries(controllers)) {
    for (const [method, handler] of Object.entries(controller)) {
      const res = fakeRes();
      res.resume();
      await handler(req(), res);
      handlers += 1;
      const responded = res.body !== undefined || res.ended || res.headers['content-type'] !== undefined;
      assert.ok(responded, `${name}.${method} tidak menulis respons`);
      assert.ok(res.statusCode >= 200 && res.statusCode < 300, `${name}.${method}: ${res.statusCode}`);
    }
  }
  assert.ok(handlers > 60, `hanya ${handlers} handler`);
  assert.ok(calls.length >= handlers - 5);
});

test('unduh dokumen: nama berkas aman di header, stream di-pipe, error stream menutup koneksi', async () => {
  const { services } = recordingServices({
    'documentService.downloadDocument': async () => ({ stream: Readable.from([Buffer.from('%PDF')]), mimeType: 'application/pdf', fileName: 'KTP "Andi"\\ é.pdf' }),
  });
  const { document } = createControllers(services);
  const res = fakeRes();
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  await document.downloadDocument(req(), res);
  await new Promise((resolve) => res.on('end', resolve));
  assert.equal(res.headers['content-type'], 'application/pdf');
  assert.equal(res.headers['content-disposition'], `inline; filename="KTP _Andi__ _.pdf"; filename*=UTF-8''${encodeURIComponent('KTP "Andi"\\ é.pdf')}`);
  assert.equal(res.headers['cache-control'], 'private, no-store');
  assert.equal(Buffer.concat(chunks).toString(), '%PDF');

  for (const [key, controller, method] of [
    ['documentService.downloadDocument', 'document', 'downloadDocument'],
    ['developerService.getLogoFile', 'developer', 'logoFile'],
    ['propertyImageService.getPropertyImageFile', 'propertyImage', 'imageFile'],
  ]) {
    const broken = new Readable({ read() {} });
    const { services: s } = recordingServices({ [key]: async () => ({ stream: broken, mimeType: 'x', fileName: 'a', storageKey: 'a.png' }) });
    const r = fakeRes();
    r.on('error', () => {});
    await createControllers(s)[controller][method](req(), r);
    broken.emit('error', new Error('storage putus'));
    assert.equal(r.destroyed, true, `${controller}.${method}`);
  }
});

test('simulasi: user dari token, alasan dipisah dari perubahan, paginasi', async () => {
  const { services, calls } = recordingServices();
  const { simulation } = createControllers(services);
  // Validasi zod membuang field asing, jadi appUsersId kiriman klien tidak sampai ke controller.
  const body = S.saveSimulation.parse({ appUsersId: 999, simulationType: 'INSTALLMENT', propertyPrice: 5e8, dpPercentage: 20, tenorMonths: 120, ratesId: 1 });
  assert.equal('appUsersId' in body, false);
  await simulation.save(req({ body }), fakeRes());
  assert.equal(calls.at(-1).input.appUsersId, 7, 'pemilik simulasi selalu dari token');

  await simulation.updateParameters(req({ body: { reason: 'Kebijakan', dsrLimitPercent: 35 } }), fakeRes());
  assert.deepEqual(calls.at(-1).input, { actor: req().user, changes: { dsrLimitPercent: 35 }, reason: 'Kebijakan' });

  const res = fakeRes();
  await simulation.listMine(req({ query: { simulationType: 'AFFORDABILITY' } }), res);
  assert.deepEqual(calls.at(-1).input.page, { page: 1, pageSize: 20 });
  assert.equal(calls.at(-1).input.simulationType, 'AFFORDABILITY');
  assert.deepEqual(res.body.meta, { page: 1, pageSize: 20, total: 1, totalPages: 1 });

  const removed = fakeRes();
  await simulation.remove(req(), removed);
  assert.equal(removed.statusCode, 204);
});

test('developer: daftar publik tanpa meta paginasi; logo diberi versi', async () => {
  const { services } = recordingServices({
    'developerService.listDevelopers': async () => ({ public: true, items: [{ developersId: 2, logoKey: 'logo.png' }, { developersId: 3, logoKey: null }] }),
  });
  const res = fakeRes();
  await createControllers(services).developer.listDevelopers(req(), res);
  assert.equal(res.body.meta, undefined);
  assert.match(res.body.data[0].logoUrl, /^\/api\/v1\/developers\/2\/logo\/file\?v=[0-9a-f]{8}$/);
  assert.equal(res.body.data[1].logoUrl, null);

  const paged = fakeRes();
  await createControllers(recordingServices().services).developer.listDevelopers(req(), paged);
  assert.deepEqual(paged.body.meta, { page: 2, pageSize: 5, total: 1, totalPages: 1 });
});

test('gambar properti: isPrimary default false; displayOrder lebih diutamakan dari sortOrder', async () => {
  const { services, calls } = recordingServices();
  const { propertyImage } = createControllers(services);
  await propertyImage.addImage(req({ body: {} }), fakeRes());
  assert.equal(calls.at(-1).input.isPrimary, false);
  assert.equal(calls.at(-1).input.sortOrder, undefined);
  await propertyImage.addImage(req({ body: { isPrimary: true, displayOrder: 1, sortOrder: 5 } }), fakeRes());
  assert.equal(calls.at(-1).input.sortOrder, 1);
  await propertyImage.addImage(req({ body: { sortOrder: 5 } }), fakeRes());
  assert.equal(calls.at(-1).input.sortOrder, 5);
});

test('review: narrative hanya bila query sudah boolean true (hasil validasi)', async () => {
  const { services, calls } = recordingServices();
  const { review } = createControllers(services);
  await review.predict(req({ query: { narrative: true } }), fakeRes());
  assert.equal(calls.at(-1).input.narrative, true);
  await review.predict(req({ query: { narrative: 'true' } }), fakeRes());
  assert.equal(calls.at(-1).input.narrative, false);
});
