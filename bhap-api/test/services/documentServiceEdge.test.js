import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import DocumentService from '../../src/services/documentService.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';

const nasabah = new User({ appUsersId: 7, role: 'NASABAH' });
const staff = new User({ appUsersId: 2, role: 'STAFF', branchesId: 1 });
const file = { buffer: Buffer.from('jpeg'), size: 4, mimeType: 'image/jpeg', extension: '.jpg', originalName: 'ktp.jpg' };

function build({ application = {}, missingApp = false, document, documents = {}, moved = 1, revisionRequests, extra = {} } = {}) {
  const app = new Application({ applicationsId: 12, appUsersId: 7, branchesId: 1, status: 'SUBMITTED', employmentStatus: 'KARYAWAN_TETAP', ...application });
  const history = [];
  const transitions = [];
  const deps = {
    applications: {
      findById: async () => (missingApp ? null : app),
      transitionStatus: async (...args) => { transitions.push(args); return moved; },
    },
    documents: {
      create: async (data) => ({ documentsId: 21, ...data, verificationStatus: 'PENDING', isLatest: true }),
      findById: async () => (document === undefined ? { documentsId: 21, applicationsId: 12, docType: 'KTP', fileUrl: 'k.jpg', mimeType: 'image/jpeg', fileName: 'ktp.jpg' } : document),
      listByApplication: async () => [],
      verify: async (id, data) => ({ documentsId: id, docType: 'KTP', ...data }),
      verifiedTypes: async () => ['KTP'],
      ...documents,
    },
    statusHistory: { create: async (row) => history.push(row) },
    revisionRequests,
    fileStorage: { save: async (buffer) => ({ storageKey: 'app-12-KTP-1.jpg', size: buffer.length }), readStream: async (key) => Readable.from([key]) },
    unitOfWork: { run: async (work) => work({ id: 'tx' }) },
    now: () => Date.parse('2026-12-29T03:00:00Z'),
    ...extra,
  };
  return { svc: new DocumentService(deps), history, transitions };
}

test('unggah: pengajuan orang lain = 404; status tidak menerima unggahan; file terlalu besar', async () => {
  await assert.rejects(build({ missingApp: true }).svc.uploadDocument({ actor: nasabah, applicationsId: 12, docType: 'KTP', file }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(build().svc.uploadDocument({ actor: new User({ appUsersId: 8, role: 'NASABAH' }), applicationsId: 12, docType: 'KTP', file }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(build({ application: { status: 'UNDER_REVIEW' } }).svc.uploadDocument({ actor: nasabah, applicationsId: 12, docType: 'KTP', file }), (e) => e.code === 'INVALID_STATE_TRANSITION');
  await assert.rejects(build({ extra: { dsrLimitPercent: 35 } }).svc.uploadDocument({ actor: nasabah, applicationsId: 12, docType: 'KTP', file: { ...file, size: 6_000_000 } }),
    (e) => e.code === 'FILE_TOO_LARGE' && /5 MB/.test(e.message));
});

test('unggah pertama memindahkan SUBMITTED -> DOCUMENT_VERIFICATION; balapan status diabaikan', async () => {
  const { svc, history, transitions } = build();
  const doc = await svc.uploadDocument({ actor: nasabah, applicationsId: 12, docType: 'KTP', file });
  assert.equal(doc.docType, 'KTP');
  assert.deepEqual(history.map((h) => [h.event ?? null, h.toStatus]), [['DOCUMENT_UPLOADED', 'SUBMITTED'], [null, 'DOCUMENT_VERIFICATION']]);
  assert.equal(transitions[0][2], 'DOCUMENT_VERIFICATION');

  const race = build({ moved: 0 });
  await race.svc.uploadDocument({ actor: nasabah, applicationsId: 12, docType: 'KTP', file });
  assert.equal(race.history.length, 1, 'unggahan tetap tersimpan walau status sudah dipindah request lain');

  const later = build({ application: { status: 'DOCUMENT_VERIFICATION' } });
  await later.svc.uploadDocument({ actor: nasabah, applicationsId: 12, docType: 'NPWP', file });
  assert.equal(later.transitions.length, 0);
});

test('daftar dokumen: hanya yang berhak; permintaan revisi terbuka ikut dihitung', async () => {
  await assert.rejects(build({ missingApp: true }).svc.listDocuments({ actor: nasabah, applicationsId: 12 }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(build().svc.listDocuments({ actor: new User({ appUsersId: 2, role: 'STAFF', branchesId: 9 }), applicationsId: 12 }), (e) => e.code === 'NOT_FOUND');
  const listOpen = mock.fn(async () => []);
  await build({ revisionRequests: { listOpen } }).svc.listDocuments({ actor: staff, applicationsId: 12 });
  assert.equal(listOpen.mock.callCount(), 1);
  await build().svc.listDocuments({ actor: nasabah, applicationsId: 12 });
});

test('unduh dokumen: stream dari storage, nama/mime fallback, dokumen pengajuan lain = 404', async () => {
  const ok = await build().svc.downloadDocument({ actor: staff, applicationsId: 12, documentsId: 21 });
  assert.equal(ok.mimeType, 'image/jpeg');
  assert.equal(ok.fileName, 'ktp.jpg');
  const fallback = await build({ document: { documentsId: 21, applicationsId: '12', docType: 'NPWP', fileUrl: 'n' } }).svc.downloadDocument({ actor: nasabah, applicationsId: 12, documentsId: 21 });
  assert.equal(fallback.mimeType, 'application/octet-stream');
  assert.equal(fallback.fileName, 'NPWP-21');

  await assert.rejects(build({ missingApp: true }).svc.downloadDocument({ actor: nasabah, applicationsId: 12, documentsId: 21 }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(build({ document: null }).svc.downloadDocument({ actor: nasabah, applicationsId: 12, documentsId: 21 }), /Dokumen tidak ditemukan/);
  await assert.rejects(build({ document: { applicationsId: 13 } }).svc.downloadDocument({ actor: nasabah, applicationsId: 12, documentsId: 21 }), /Dokumen tidak ditemukan/);
});

test('verifikasi: pengajuan/dokumen tidak valid dan versi lama ditolak', async () => {
  const input = { actor: staff, applicationsId: 12, documentsId: 21, verificationStatus: 'VERIFIED' };
  await assert.rejects(build({ missingApp: true }).svc.verifyDocument(input), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(build({ application: { status: 'DOCUMENT_VERIFICATION' }, document: null }).svc.verifyDocument(input), /Dokumen tidak ditemukan/);
  await assert.rejects(build({ application: { status: 'DOCUMENT_VERIFICATION' }, document: { applicationsId: 13 } }).svc.verifyDocument(input), /Dokumen tidak ditemukan/);
  await assert.rejects(build({ application: { status: 'DOCUMENT_VERIFICATION' }, document: { applicationsId: 12, isLatest: false } }).svc.verifyDocument(input), (e) => e.code === 'INVALID_STATE_TRANSITION');
});

test('verifikasi: tolak tanpa repositori revisi tetap memindahkan status; belum semua terverifikasi tetap di VERIFICATION', async () => {
  const rejected = build({ application: { status: 'DOCUMENT_VERIFICATION' } });
  const result = await rejected.svc.verifyDocument({ actor: staff, applicationsId: 12, documentsId: 21, verificationStatus: 'REJECTED', rejectionReason: 'Buram' });
  assert.equal(result.applicationStatus, 'DOCUMENT_REVISION');
  assert.equal(rejected.transitions[0][5].revisionDueDate, '2027-01-05');

  const partial = build({ application: { status: 'DOCUMENT_VERIFICATION', employmentStatus: 'STATUS_BARU' } });
  const verified = await partial.svc.verifyDocument({ actor: staff, applicationsId: 12, documentsId: 21, verificationStatus: 'VERIFIED' });
  assert.equal(verified.applicationStatus, 'DOCUMENT_VERIFICATION');

  const race = build({ application: { status: 'DOCUMENT_VERIFICATION' }, moved: 0 });
  await assert.rejects(race.svc.verifyDocument({ actor: staff, applicationsId: 12, documentsId: 21, verificationStatus: 'REJECTED', rejectionReason: 'x' }),
    (e) => e.code === 'INVALID_STATE_TRANSITION');
});

test('kirim perbaikan: hanya pemilik, hanya saat DOCUMENT_REVISION, semua dokumen diminta harus baru', async () => {
  const requestedAt = '2026-12-28T00:00:00Z';
  const revisionRequests = { listOpen: async () => [{ docType: 'KTP', requestedAt }, { docType: 'NPWP', requestedAt }, { docType: 'NPWP', requestedAt }], resolveAll: mock.fn(async () => {}) };
  const stale = [
    { docType: 'KTP', uploadedAt: '2026-12-28T05:00:00Z' },
    { docType: 'NPWP', uploadedAt: '2026-12-27T00:00:00Z' },
    { docType: 'NPWP', uploadedAt: '2026-12-29T00:00:00Z', isLatest: false },
  ];
  const revision = { application: { status: 'DOCUMENT_REVISION' }, revisionRequests };

  await assert.rejects(build({ missingApp: true }).svc.submitRevision({ actor: nasabah, applicationsId: 12 }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(build({ ...revision }).svc.submitRevision({ actor: new User({ appUsersId: 8, role: 'NASABAH' }), applicationsId: 12 }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(build().svc.submitRevision({ actor: nasabah, applicationsId: 12 }), (e) => e.code === 'INVALID_STATE_TRANSITION');
  await assert.rejects(build({ ...revision, documents: { listByApplication: async () => stale } }).svc.submitRevision({ actor: nasabah, applicationsId: 12 }),
    (e) => e.code === 'DOCUMENTS_INCOMPLETE' && JSON.stringify(e.details.missing) === '["NPWP"]');

  const fresh = [...stale, { docType: 'NPWP', uploadedAt: '2026-12-28T00:00:00Z' }];
  const ok = build({ ...revision, documents: { listByApplication: async () => fresh } });
  assert.deepEqual(await ok.svc.submitRevision({ actor: nasabah, applicationsId: 12 }), { applicationsId: 12, status: 'DOCUMENT_VERIFICATION' });
  assert.equal(revisionRequests.resolveAll.mock.callCount(), 1);
  assert.equal(ok.history[0].notes, 'Perbaikan dokumen dikirim');

  const legacy = build({ application: { status: 'DOCUMENT_REVISION' } });
  assert.equal((await legacy.svc.submitRevision({ actor: nasabah, applicationsId: 12 })).status, 'DOCUMENT_VERIFICATION', 'tanpa repositori revisi: tidak ada yang wajib');
});
