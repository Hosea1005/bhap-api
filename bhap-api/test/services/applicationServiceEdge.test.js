import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import ApplicationService from '../../src/services/applicationService.js';
import { staticParameters } from '../../src/services/simulationParameterService.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';
import logger from '../../src/utils/logger.js';

const NOW = Date.parse('2026-12-29T03:00:00Z');
const nasabah = new User({ appUsersId: 7, role: 'NASABAH', dataConsentAt: '2026-12-01T00:00:00Z' });
const staff = new User({ appUsersId: 2, role: 'STAFF', branchesId: 1 });
const approver = new User({ appUsersId: 3, role: 'APPROVER', branchesId: 1 });
const admin = new User({ appUsersId: 1, role: 'ADMIN' });

const INPUT = {
  propertiesId: 3, ratesId: 1, branchesId: 1, tenorMonths: 240, dpPercentage: 20, dpSource: 'TABUNGAN',
  monthlyIncome: 25_000_000, birthDate: '1990-01-01', maritalStatus: 'MENIKAH', address: 'Jl. Melati 10',
  employmentStatus: 'KARYAWAN_TETAP', companyName: 'PT Contoh', employmentDurationMonths: 60, statementsAccepted: true,
};
const RATE = { ratesId: 1, rateName: 'Fix', interestRate: 7.5, isActive: true, minTenorMonths: 12, maxTenorMonths: 360 };
const PROPERTY = { propertiesId: 3, price: 500_000_000, status: 'AVAILABLE', developerActive: true, unitQuota: null, unitsRemaining: null };

function build(overrides = {}) {
  const history = [];
  const copies = [];
  const deps = {
    applications: {
      findActiveByUser: async () => null,
      nextApplicationNumber: async () => 'KPR-2026-0099',
      create: async (data) => ({ applicationsId: 50, applicationNumber: data.applicationNumber, status: data.status, loanAmount: data.loanAmount }),
      findById: async (id) => new Application({ applicationsId: id, appUsersId: 9, status: 'REJECTED', branchesId: 1 }),
      search: mock.fn(async () => ({ items: [{ applicationsId: 1, status: 'PENDING_APPROVAL' }], total: 1 })),
      ...overrides.applications,
    },
    properties: { findById: async () => PROPERTY, ...overrides.properties },
    rates: { findById: async () => RATE, ...overrides.rates },
    branches: 'branches' in overrides ? overrides.branches : { findById: async () => ({ branchesId: 1, isActive: true }) },
    statusHistory: {
      create: async (row) => history.push(row),
      listByApplication: async () => [
        { fromStatus: 'UNDER_REVIEW', toStatus: 'PENDING_APPROVAL', notes: 'internal' },
        { fromStatus: 'PENDING_APPROVAL', toStatus: 'APPROVED', notes: 'catatan pemutus' },
      ],
    },
    documents: {
      findLatestByIds: async (_, ids) => ids.map((id) => ({ documentsId: id, docType: id === 21 ? 'KTP' : id === 22 ? 'NPWP' : 'SLIP_GAJI', fileUrl: `f${id}`, fileName: `n${id}`, fileSize: 1, mimeType: 'image/jpeg' })),
      create: async (data) => { copies.push(data); return { documentsId: 100 + copies.length, ...data, verificationStatus: 'PENDING', isLatest: true }; },
      ...overrides.documents,
    },
    confirmations: overrides.confirmations,
    unitOfWork: { run: async (work) => work({ id: 'tx' }) },
    parameters: staticParameters(),
    now: () => NOW,
    ...overrides.extra,
  };
  return { svc: new ApplicationService(deps), history, copies, deps };
}

const reject = (promise, code, field) => assert.rejects(promise, (e) => e.code === code && (field === undefined || e.details?.field === field));

test('pengajuan: syarat persetujuan data dan satu pengajuan aktif', async () => {
  await reject(build().svc.createApplication({ actor: new User({ appUsersId: 7, role: 'NASABAH' }), input: INPUT }), 'CONSENT_REQUIRED');
  await reject(build({ applications: { findActiveByUser: async () => ({ applicationsId: 12 }) } }).svc.createApplication({ actor: nasabah, input: INPUT }), 'ACTIVE_APPLICATION_EXISTS');
});

test('pengajuan: properti tidak tersedia (hilang, terjual, developer nonaktif)', async () => {
  for (const property of [null, { ...PROPERTY, status: 'SOLD' }, { ...PROPERTY, developerActive: false }]) {
    await reject(build({ properties: { findById: async () => property } }).svc.createApplication({ actor: nasabah, input: INPUT }), 'BUSINESS_RULE_VIOLATED', 'propertiesId');
  }
});

test('pengajuan: produk bunga hilang jadi aturan bisnis; error lain diteruskan; cabang tidak aktif', async () => {
  await assert.rejects(build({ rates: { findById: async () => null } }).svc.createApplication({ actor: nasabah, input: INPUT }),
    (e) => e.code === 'BUSINESS_RULE_VIOLATED' && /Produk bunga tidak ditemukan/.test(e.message));
  await assert.rejects(build({ rates: { findById: async () => { throw new Error('ORA-03113'); } } }).svc.createApplication({ actor: nasabah, input: INPUT }), /ORA-03113/);
  await reject(build({ branches: { findById: async () => ({ isActive: false }) } }).svc.createApplication({ actor: nasabah, input: INPUT }), 'BUSINESS_RULE_VIOLATED', 'branchesId');
  await reject(build({ branches: { findById: async () => null } }).svc.createApplication({ actor: nasabah, input: INPUT }), 'BUSINESS_RULE_VIOLATED', 'branchesId');
});

test('pengajuan: usia, DP, tenor, dan penghasilan divalidasi dengan parameter aktif', async () => {
  const { svc } = build();
  const cases = [
    [{ birthDate: '2010-01-01' }, 'birthDate'],
    [{ dpPercentage: 5 }, 'dpPercentage'],
    [{ dpPercentage: 95 }, 'dpPercentage'],
    [{ tenorMonths: 361 }, null],
    [{ monthlyIncome: 0 }, 'monthlyIncome'],
  ];
  for (const [patch, field] of cases) {
    await assert.rejects(svc.createApplication({ actor: nasabah, input: { ...INPUT, ...patch } }),
      (e) => (field ? e.details?.field === field : /Tenor/.test(e.message)), JSON.stringify(patch));
  }
  // Tenor di bawah parameter tapi di dalam rentang produk bunga.
  const strict = build({ extra: { parameters: staticParameters({ tenorMinMonths: 60 }) } }).svc;
  await reject(strict.createApplication({ actor: nasabah, input: { ...INPUT, tenorMonths: 24 } }), 'BUSINESS_RULE_VIOLATED', 'tenorMonths');
});

test('pengajuan tanpa repository cabang tetap jalan; cicilan lain default 0', async () => {
  const { svc, history } = build({ branches: undefined });
  const created = await svc.createApplication({ actor: nasabah, input: INPUT });
  assert.equal(created.applicationNumber, 'KPR-2026-0099');
  assert.deepEqual(created.reusedDocuments, []);
  assert.equal(history[0].notes, null);
  assert.equal(history[0].fromStatus, null);
});

test('ajukan ulang: dokumen KTP/NPWP disalin ke pengajuan baru dan dicatat di timeline', async () => {
  const { svc, history, copies } = build();
  const created = await svc.createApplication({ actor: new User({ appUsersId: 9, role: 'NASABAH', dataConsentAt: 'x' }),
    input: { ...INPUT, previousApplicationsId: 40, reuseDocumentIds: [21, 22, 21] } });
  assert.equal(copies.length, 2);
  assert.deepEqual(copies[0], { applicationsId: 50, docType: 'KTP', fileUrl: 'f21', fileName: 'n21', fileSize: 1, mimeType: 'image/jpeg' });
  assert.equal(created.reusedDocuments.length, 2);
  assert.equal(history[0].notes, 'Pengajuan ulang dibuat nasabah');
  assert.deepEqual(history.slice(1).map((h) => [h.event, h.docType]), [['DOCUMENT_UPLOADED', 'KTP'], ['DOCUMENT_UPLOADED', 'NPWP']]);
});

test('ajukan ulang: aturan pengajuan sebelumnya dan dokumen yang boleh dipakai', async () => {
  const owner = new User({ appUsersId: 9, role: 'NASABAH', dataConsentAt: 'x' });
  await reject(build().svc.createApplication({ actor: nasabah, input: { ...INPUT, reuseDocumentIds: [21] } }), 'BUSINESS_RULE_VIOLATED', 'reuseDocumentIds');

  for (const previous of [null, new Application({ applicationsId: 40, appUsersId: 8, status: 'REJECTED' }), new Application({ applicationsId: 40, appUsersId: 9, status: 'COMPLETED' })]) {
    await reject(build({ applications: { findById: async () => previous } }).svc.createApplication({ actor: owner, input: { ...INPUT, previousApplicationsId: 40 } }),
      'BUSINESS_RULE_VIOLATED', 'previousApplicationsId');
  }
  await reject(build().svc.createApplication({ actor: owner, input: { ...INPUT, previousApplicationsId: 40, reuseDocumentIds: [23] } }), 'BUSINESS_RULE_VIOLATED', 'reuseDocumentIds');
  await reject(build({ documents: { findLatestByIds: async () => [{ docType: 'KTP' }, { docType: 'KTP' }] } })
    .svc.createApplication({ actor: owner, input: { ...INPUT, previousApplicationsId: 40, reuseDocumentIds: [21, 24] } }), 'BUSINESS_RULE_VIOLATED', 'reuseDocumentIds');
  await reject(build({ documents: { findLatestByIds: async () => [] } })
    .svc.createApplication({ actor: owner, input: { ...INPUT, previousApplicationsId: 40, reuseDocumentIds: [21] } }), 'BUSINESS_RULE_VIOLATED', 'reuseDocumentIds');
});

test('konfirmasi pra-pengajuan: dikonsumsi gagal -> alasan USED atau EXPIRED', async () => {
  const confirmation = { confirmationId: 'cf-1', appUsersId: 7, status: 'APPROVED', applicationsId: null };
  const confirmations = (usedBy) => ({
    expireDueForUser: async () => {},
    findById: mock.fn(async () => ({ ...confirmation, applicationsId: usedBy })),
    consume: async () => 0,
  });
  // Saat dicek masih bebas, saat dikonsumsi sudah dipakai pengajuan lain / kedaluwarsa.
  let reads = 0;
  const racing = { ...confirmations(null), findById: async () => ({ ...confirmation, applicationsId: reads++ === 0 ? null : 77 }) };
  await assert.rejects(build({ confirmations: racing }).svc.createApplication({ actor: nasabah, input: { ...INPUT, confirmationId: 'cf-1' } }),
    (e) => e.code === 'CONFIRMATION_NOT_APPROVED' && e.details.status === 'USED');
  await assert.rejects(build({ confirmations: confirmations(null) }).svc.createApplication({ actor: nasabah, input: { ...INPUT, confirmationId: 'cf-1' } }),
    (e) => e.code === 'CONFIRMATION_NOT_APPROVED' && e.details.status === 'EXPIRED');
});

test('pencarian: nasabah dibatasi miliknya dan status internal disamarkan; petugas melihat cabangnya', async () => {
  const { svc, deps } = build();
  const mine = await svc.searchApplications({ actor: nasabah, filter: { appUsersId: 99, statuses: ['UNDER_REVIEW'] }, page: { page: 1 } });
  const [scoped] = deps.applications.search.mock.calls[0].arguments;
  assert.equal(scoped.appUsersId, 7);
  assert.deepEqual(scoped.statuses, ['UNDER_REVIEW', 'PENDING_APPROVAL']);
  assert.equal(scoped.officerView, false);
  assert.equal(mine.items[0].status, 'UNDER_REVIEW');

  assert.deepEqual(await svc.searchApplications({ actor: nasabah, filter: { statuses: ['PENDING_APPROVAL'] }, page: {} }), { items: [], total: 0 });
  assert.equal(deps.applications.search.mock.callCount(), 1);

  const officer = await svc.searchApplications({ actor: staff, filter: { appUsersId: 99 }, page: {} });
  const [staffScope] = deps.applications.search.mock.calls[1].arguments;
  assert.equal(staffScope.branchScope, 1);
  assert.equal('appUsersId' in staffScope, false);
  assert.equal(officer.items[0].status, 'PENDING_APPROVAL');

  await svc.searchApplications({ actor: new User({ appUsersId: 4, role: 'CREDIT_ADMIN' }), filter: {}, page: {} });
  assert.equal(deps.applications.search.mock.calls[2].arguments[0].branchScope, null);
  await svc.searchApplications({ actor: admin, filter: {}, page: {} });
  assert.equal('branchScope' in deps.applications.search.mock.calls[3].arguments[0], false);
  await svc.searchApplications({ actor: { appUsersId: 7 }, filter: {}, page: {} });
});

test('timeline: petugas melihat semua baris, nasabah versi yang disaring', async () => {
  const { svc } = build({ applications: { findById: async (id) => (id === 404 ? null : new Application({ applicationsId: id, appUsersId: 7, branchesId: 1 })) } });
  assert.equal((await svc.getApplicationTimeline({ actor: staff, id: 12 })).length, 2);
  const forApplicant = await svc.getApplicationTimeline({ actor: nasabah, id: 12 });
  assert.ok(forApplicant.every((row) => row.toStatus !== 'PENDING_APPROVAL'));
  await assert.rejects(svc.getApplicationTimeline({ actor: nasabah, id: 404 }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(svc.getApplicationTimeline({ actor: new User({ appUsersId: 8, role: 'NASABAH' }), id: 12 }), (e) => e.code === 'NOT_FOUND');
});

function detailService({ identities, extra = {}, application = {} } = {}) {
  const app = new Application({ applicationsId: 12, appUsersId: 7, propertiesId: 3, branchesId: 1, status: 'UNDER_REVIEW', birthDate: '1990-01-01', ...application });
  return build({
    applications: { findDetailById: async (id) => (id === 404 ? null : { application: app, applicant: { appUsersId: 7, name: 'Andi' }, property: { name: 'Griya' } }) },
    extra: {
      documents: { listByApplication: async () => [] },
      scores: { findLatestByApplication: async () => null },
      simulations: { listByUser: async () => ({ items: [{ simulationsId: 5 }] }) },
      properties: undefined,
      identities,
      ...extra,
    },
  }).svc;
}

test('detail: tanpa repositori opsional (properti, persetujuan, revisi, identitas) tetap lengkap', async () => {
  const detail = await detailService().getApplicationDetail({ actor: nasabah, id: 12 });
  assert.deepEqual(detail.property, { name: 'Griya', unitQuota: null, unitsRemaining: null, latitude: null, longitude: null });
  assert.equal(detail.applicant.nikMasked, null);
  assert.deepEqual(detail.requestedDocs, []);
  assert.equal(detail.internal, undefined);
  assert.deepEqual(detail.simulations, [{ simulationsId: 5 }]);
  await assert.rejects(detailService().getApplicationDetail({ actor: nasabah, id: 404 }), (e) => e.code === 'NOT_FOUND');
});

test('detail: petugas mendapat data internal; identitas gagal dibaca tidak menggagalkan detail', async () => {
  const log = mock.method(logger, 'error', () => {});
  const svc = detailService({
    identities: { findByUserId: async () => { throw new Error('kunci PII salah'); } },
    extra: {
      approvals: { listByApplication: async () => [] },
      revisionRequests: { listOpen: async () => [{ docType: 'KTP', reason: 'Buram', requestedAt: 'x' }] },
      properties: { findById: async () => ({ ...PROPERTY, unitQuota: 10, unitsRemaining: 3, latitude: -6.2, longitude: 106.8 }) },
    },
  });
  const detail = await svc.getApplicationDetail({ actor: approver, id: 12 });
  assert.equal(log.mock.callCount(), 1);
  assert.equal(detail.applicant.identity, null);
  assert.ok(detail.internal);
  assert.deepEqual(detail.requestedDocs, [{ docType: 'KTP', reason: 'Buram' }]);
  assert.equal(detail.property.unitsRemaining, 3);

  const noHistory = detailService({ extra: { statusHistory: undefined } });
  assert.ok((await noHistory.getApplicationDetail({ actor: admin, id: 12 })).internal);
  mock.restoreAll();
});

test('konfirmasi per pengajuan: PIN langsung disetujui, push menunggu; pengajuan sudah diputus ditolak', async () => {
  const calls = [];
  const confirmations = {
    expireDue: async (id) => calls.push(`expire:${id}`),
    create: async (data) => { calls.push(`create:${data.status}`); return { ...data, expiresAt: 'nanti' }; },
    approvePending: async (id) => calls.push(`approve:${id}`),
    findById: async () => null,
  };
  const { svc } = build({ confirmations, applications: { findById: async (id) => new Application({ applicationsId: id, appUsersId: 7, status: id === 13 ? 'APPROVED' : 'DOCUMENT_VERIFICATION' }) } });

  const pin = await svc.requestConfirmation({ actor: nasabah, id: 12, channel: 'WONDR_PIN', wondrConfirmationToken: 't' });
  assert.equal(pin.status, 'APPROVED');
  assert.equal(pin.confirmationId, `cf-12-${NOW}`);
  assert.equal(pin.decidedAt, null);
  const push = await svc.requestConfirmation({ actor: nasabah, id: 12, channel: 'WONDR_PUSH' });
  assert.equal(push.status, 'PENDING');
  assert.deepEqual(calls, ['expire:12', 'create:APPROVED', 'approve:12', 'expire:12', 'create:PENDING']);

  await assert.rejects(svc.requestConfirmation({ actor: nasabah, id: 13, channel: 'WONDR_PIN' }), (e) => e.code === 'INVALID_STATE_TRANSITION');
  await assert.rejects(svc.requestConfirmation({ actor: new User({ appUsersId: 8, role: 'NASABAH' }), id: 12, channel: 'WONDR_PIN' }), (e) => e.code === 'NOT_FOUND');
});

test('cek status konfirmasi: pending dikadaluarsakan dulu; milik pengajuan/pengguna lain = 404', async () => {
  let status = 'PENDING';
  const reads = [];
  const confirmations = {
    findById: async (id) => { reads.push(id); return id === 'cf-x' ? null : { confirmationId: id, applicationsId: id === 'cf-pre' ? null : 12, appUsersId: 7, status, channel: 'WONDR_PUSH', expiresAt: 'e', decidedAt: null }; },
    expireDue: async () => { status = 'EXPIRED'; },
    expireDueForUser: async () => { status = 'EXPIRED'; },
  };
  const { svc } = build({ confirmations, applications: { findById: async (id) => new Application({ applicationsId: id, appUsersId: 7 }) } });

  assert.equal((await svc.getConfirmation({ actor: nasabah, id: 12, confirmationId: 'cf-1' })).status, 'EXPIRED');
  assert.equal(reads.length, 2);
  assert.equal((await svc.getConfirmation({ actor: nasabah, id: 12, confirmationId: 'cf-1' })).status, 'EXPIRED');
  assert.equal(reads.length, 3, 'status final tidak dibaca ulang');
  await assert.rejects(svc.getConfirmation({ actor: nasabah, id: 12, confirmationId: 'cf-x' }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(svc.getConfirmation({ actor: nasabah, id: 13, confirmationId: 'cf-1' }), (e) => e.code === 'NOT_FOUND');

  status = 'PENDING';
  assert.equal((await svc.getPreConfirmation({ actor: nasabah, confirmationId: 'cf-1' })).status, 'PENDING', 'sudah terikat pengajuan: tidak diproses ulang');
  assert.equal((await svc.getPreConfirmation({ actor: nasabah, confirmationId: 'cf-pre' })).status, 'EXPIRED', 'pra-pengajuan pending dikadaluarsakan dulu');
  await assert.rejects(svc.getPreConfirmation({ actor: nasabah, confirmationId: 'cf-x' }), (e) => e.code === 'NOT_FOUND');
  await assert.rejects(svc.getPreConfirmation({ actor: new User({ appUsersId: 8, role: 'NASABAH' }), confirmationId: 'cf-1' }), (e) => e.code === 'NOT_FOUND');
});

test('konfirmasi pra-pengajuan: ditolak bila masih punya pengajuan aktif', async () => {
  const { svc } = build({ applications: { findActiveByUser: async () => ({ applicationsId: 12 }) }, confirmations: {} });
  await assert.rejects(svc.requestPreConfirmation({ actor: nasabah, channel: 'WONDR_PIN' }), (e) => e.code === 'ACTIVE_APPLICATION_EXISTS');
});
