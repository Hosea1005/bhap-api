import test, { before, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { Op } from 'sequelize';

import { initTestDatabase, stubModel, args, TX, literalText } from '../helpers/db.js';
import { AkadSchedule, Document } from '../../src/database/models/index.js';
import AkadScheduleRepository from '../../src/repositories/akadScheduleRepository.js';
import DocumentRepository from '../../src/repositories/documentRepository.js';
import pii from '../../src/database/pii.js';

before(initTestDatabase);
afterEach(() => mock.restoreAll());

// ---- AkadScheduleRepository ---------------------------------------------------------

const akad = new AkadScheduleRepository();
const at = new Date('2027-01-04T02:00:00Z');
const scheduleRow = (overrides = {}) => ({
  akadSchedulesId: 4, applicationsId: 12, scheduledAt: at, branchesId: 3, notaryName: 'Notaris A', notes: 'Bawa KTP',
  status: 'ACTIVE', reason: null, createdBy: 2, createdAt: at,
  branch: { branchesId: 3, name: 'KC Bekasi', address: 'Jl. A', city: 'Bekasi', latitude: -6.2, longitude: null },
  creator: { name: pii().encrypt('Siti') },
  ...overrides,
});

test('jadwal akad: cabang lengkap dan nama pembuat didekripsi', async () => {
  const { findAll } = stubModel(AkadSchedule, { findAll: [scheduleRow()] });
  const [schedule] = await akad.listByApplication(12, TX);
  assert.equal(schedule.scheduledAt, '2027-01-04T02:00:00.000Z');
  assert.deepEqual(schedule.branch, { branchesId: 3, name: 'KC Bekasi', address: 'Jl. A', city: 'Bekasi', latitude: -6.2, longitude: null });
  assert.equal(schedule.createdByName, 'Siti');
  assert.equal(schedule.reason, null);
  assert.deepEqual(args(findAll)[0].where, { applicationsId: 12 });
  assert.equal(args(findAll)[0].transaction, TX.transaction);
});

test('jadwal akad: cabang terhapus tetap menampilkan id; pembuat tanpa nama', async () => {
  stubModel(AkadSchedule, { findByPk: scheduleRow({ branch: { branchesId: null }, creator: null, reason: 'Pindah' }) });
  const schedule = await akad.findById(4);
  assert.deepEqual(schedule.branch, { branchesId: 3, name: null, address: null, city: null, latitude: null, longitude: null });
  assert.equal(schedule.createdByName, null);
  assert.equal(schedule.reason, 'Pindah');

  mock.restoreAll();
  stubModel(AkadSchedule, { findByPk: null });
  assert.equal(await akad.findById(404, TX), null);
});

test('create dan closeActive', async () => {
  const { create, update } = stubModel(AkadSchedule, { create: { akadSchedulesId: 9 }, update: [1] });
  assert.equal(await akad.create({ applicationsId: 12, scheduledAt: '2027-01-04T02:00:00Z', branchesId: 3, notaryName: 'N', notes: 'x', createdBy: 2 }, TX), 9);
  const [values, options] = args(create);
  assert.ok(values.scheduledAt instanceof Date);
  assert.equal(values.status, 'ACTIVE');
  assert.equal(values.reason, null);
  assert.equal(options.transaction, TX.transaction);
  await akad.create({ applicationsId: 12, scheduledAt: at, reason: 'Ubah jadwal' });
  assert.equal(args(create, 1)[0].reason, 'Ubah jadwal');

  assert.equal(await akad.closeActive(4, 'CANCELLED', TX), 1);
  assert.deepEqual(args(update)[1].where, { akadSchedulesId: 4, status: 'ACTIVE' });
});

test('currentTimes: peta pengajuan -> waktu akad; daftar kosong tanpa query', async () => {
  const { findAll } = stubModel(AkadSchedule, { findAll: [{ applicationsId: '12', scheduledAt: at }] });
  const times = await akad.currentTimes([12, 13]);
  assert.equal(times.get(12), at);
  assert.deepEqual(args(findAll)[0].where.status[Op.in], ['ACTIVE', 'DONE']);
  assert.equal((await akad.currentTimes([])).size, 0);
  assert.equal(findAll.mock.callCount(), 1);
});

// ---- DocumentRepository -------------------------------------------------------------

const documents = new DocumentRepository();
const docRow = (overrides = {}) => ({
  documentsId: 21, applicationsId: 12, docType: 'KTP', fileUrl: 'ktp.jpg', fileName: 'ktp.jpg', fileSize: 1000,
  mimeType: 'image/jpeg', verificationStatus: 'PENDING', verifiedBy: null, verifiedAt: null, rejectionReason: null,
  uploadedAt: at, isLatest: 1, verifier: { name: null }, ...overrides,
});

test('findById dan listByApplication: nama verifikator didekripsi, isLatest boolean', async () => {
  const { findAll } = stubModel(Document, { findAll: [docRow({ verifier: { name: pii().encrypt('Siti') }, isLatest: 0 })] });
  const doc = await documents.findById(21, TX);
  assert.equal(doc.verifiedByName, 'Siti');
  assert.equal(doc.isLatest, false);
  assert.equal(args(findAll)[0].transaction, TX.transaction);

  const list = await documents.listByApplication(12);
  assert.equal(list.length, 1);
  assert.deepEqual(args(findAll, 1)[0].order[0], ['docType', 'ASC']);

  mock.restoreAll();
  stubModel(Document, { findAll: [] });
  assert.equal(await documents.findById(404), null);

  mock.restoreAll();
  stubModel(Document, { findAll: [docRow({ isLatest: null, verifier: null })] });
  const legacy = await documents.findById(21);
  assert.equal(legacy.isLatest, true);
  assert.equal(legacy.verifiedByName, null);
});

test('findLatestByIds: hanya versi terbaru; daftar kosong tanpa query', async () => {
  const { findAll } = stubModel(Document, { findAll: [docRow()] });
  assert.equal((await documents.findLatestByIds(12, [21, 22], TX)).length, 1);
  assert.deepEqual(args(findAll)[0].where.documentsId[Op.in], [21, 22]);
  assert.equal(args(findAll)[0].where.isLatest, 1);
  assert.deepEqual(await documents.findLatestByIds(12, []), []);
  assert.equal(findAll.mock.callCount(), 1);
});

test('create: versi lama ditandai SUPERSEDED, nama file dipotong 255', async () => {
  const { update, create } = stubModel(Document, { update: [1], create: { documentsId: 22 }, findAll: [docRow({ documentsId: 22 })] });
  const doc = await documents.create({ applicationsId: 12, docType: 'KTP', fileUrl: 'k.jpg', fileName: 'a'.repeat(300) }, TX);
  assert.equal(doc.documentsId, 22);
  assert.deepEqual(args(update)[0], { isLatest: 0, verificationStatus: 'SUPERSEDED' });
  assert.deepEqual(args(update)[1].where, { applicationsId: 12, docType: 'KTP', isLatest: 1 });
  const [values] = args(create);
  assert.equal(values.fileName.length, 255);
  assert.equal(values.verificationStatus, 'PENDING');
  assert.equal(values.verifiedAt, null);
  assert.equal(values.fileSize, null);

  await documents.create({ applicationsId: 12, docType: 'SPK', fileUrl: 's.pdf', fileName: null, verificationStatus: 'VERIFIED',
    verifiedBy: 2, fileSize: 9, mimeType: 'application/pdf' });
  const [system] = args(create, 1);
  assert.equal(system.fileName, null);
  assert.equal(literalText(system.verifiedAt), 'SYSTIMESTAMP');
});

test('verify: alasan hanya disimpan untuk REJECTED', async () => {
  const { update } = stubModel(Document, { update: [1], findAll: [docRow()] });
  await documents.verify(21, { verificationStatus: 'REJECTED', verifiedBy: 2, rejectionReason: 'Buram' }, TX);
  await documents.verify(21, { verificationStatus: 'VERIFIED', verifiedBy: 2, rejectionReason: 'Buram' });
  assert.equal(args(update)[0].rejectionReason, 'Buram');
  assert.equal(args(update, 1)[0].rejectionReason, null);
  assert.deepEqual(args(update)[1].where, { documentsId: 21 });
});

test('verifiedTypes dan typesUploadedSince', async () => {
  const { findAll } = stubModel(Document, { findAll: [{ docType: 'KTP' }, { docType: 'NPWP' }] });
  assert.deepEqual(await documents.verifiedTypes(12, TX), ['KTP', 'NPWP']);
  assert.equal(args(findAll)[0].where.verificationStatus, 'VERIFIED');
  assert.deepEqual(await documents.typesUploadedSince(12, '2026-12-01T00:00:00Z'), ['KTP', 'NPWP']);
  assert.equal(args(findAll, 1)[0].where.uploadedAt[Op.gte].fn, 'TO_TIMESTAMP');
});
