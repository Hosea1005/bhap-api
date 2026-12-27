import test from 'node:test';
import assert from 'node:assert/strict';

import ApplicationService from '../../src/services/applicationService.js';
import BranchService from '../../src/services/branchService.js';
import DecisionService from '../../src/services/decisionService.js';
import RateService from '../../src/services/rateService.js';
import { loadActiveRate } from '../../src/services/shared/loadActiveRate.js';
import { wibDatePlusDays, documentsView } from '../../src/services/shared/views.js';
import { staticParameters } from '../../src/services/simulationParameterService.js';
import { distanceKm } from '../../src/rules/geo.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';
import { searchProperties, createProperty, updateProperty } from '../../src/validators/property.schemas.js';
import { listBranches, updateBranch } from '../../src/validators/branch.schemas.js';
import { createApplication } from '../../src/validators/application.schemas.js';

/** Permintaan FE 15 Desember 2026 (A1-A4, B1, D). */

const unitOfWork = { run: (work) => work({}) };
const user = (role, appUsersId = 1, extra = {}) =>
  new User({ appUsersId, name: 'x', email: 'x@y.z', role, ...extra });

// ---------------------------------------------------------------------------
// A4 filter multi-nilai
// ---------------------------------------------------------------------------

test('A4: city, province, dan type menerima beberapa nilai dipisah koma', () => {
  const parsed = searchProperties.parse({ city: 'Bekasi, Bogor', type: 'RUMAH,RUKO', province: 'Jawa Barat' });
  assert.deepEqual(parsed.city, ['Bekasi', 'Bogor']);
  assert.deepEqual(parsed.type, ['RUMAH', 'RUKO']);
  assert.deepEqual(parsed.province, ['Jawa Barat']);

  assert.equal(searchProperties.safeParse({ type: 'RUMAH,APARTEMEN' }).success, false);
  assert.equal(searchProperties.safeParse({ city: ',' }).success, false);
});

// ---------------------------------------------------------------------------
// D: PATCH null mengosongkan, A1/A2 validasi
// ---------------------------------------------------------------------------

test('D: PATCH properti menerima null untuk field opsional, bukan untuk field wajib', () => {
  const cleared = updateProperty.parse({
    clusterTower: null,
    blockFloor: null,
    electricityWatt: null,
    hasPdamLine: null,
    hasPhoneLine: null,
    certificateType: null,
    subsidyStatus: null,
    unitQuota: null,
  });
  assert.equal(cleared.clusterTower, null);
  assert.equal(cleared.unitQuota, null);
  assert.equal(updateProperty.safeParse({ name: null }).success, false);
  assert.equal(updateProperty.safeParse({ price: null }).success, false);
});

test('A1/A2: unitQuota minimal 1; latitude dan longitude harus berpasangan', () => {
  assert.equal(updateProperty.safeParse({ unitQuota: 0 }).success, false);
  assert.equal(updateProperty.parse({ unitQuota: '12' }).unitQuota, 12);

  assert.equal(updateProperty.safeParse({ latitude: -6.2 }).success, false);
  assert.equal(updateProperty.safeParse({ latitude: -6.2, longitude: null }).success, false);
  assert.equal(updateProperty.safeParse({ latitude: -91, longitude: 106 }).success, false);
  assert.equal(updateProperty.safeParse({ latitude: null, longitude: null }).success, true);
  assert.equal(updateProperty.safeParse({ latitude: -6.2, longitude: 106.9 }).success, true);

  const base = {
    name: 'Griya Asri', developersId: 1, price: 500_000_000, city: 'Bekasi', province: 'Jawa Barat',
    address: 'Jl. Melati 1', bedrooms: 2, bathrooms: 1, landArea: 72, buildingArea: 36, type: 'RUMAH',
  };
  assert.equal(createProperty.safeParse({ ...base, latitude: -6.2 }).success, false);
  assert.equal(createProperty.safeParse({ ...base, unitQuota: 10, latitude: -6.2, longitude: 106.9 }).success, true);

  assert.equal(updateBranch.safeParse({ longitude: 106.9 }).success, false);
  assert.equal(listBranches.safeParse({ latitude: '-6.2' }).success, false);
  assert.deepEqual(listBranches.parse({ propertiesId: '3' }), { propertiesId: 3 });
});

// ---------------------------------------------------------------------------
// A2 jarak cabang
// ---------------------------------------------------------------------------

test('A2: distanceKm garis lurus, null bila koordinat tidak lengkap', () => {
  // Monas -> Bekasi kira-kira 18-19 km.
  const km = distanceKm({ latitude: -6.1754, longitude: 106.8272 }, { latitude: -6.2383, longitude: 106.9756 });
  assert.ok(km > 17 && km < 20, String(km));
  assert.equal(distanceKm({ latitude: -6.2, longitude: 106.8 }, { latitude: null, longitude: null }), null);
  assert.equal(distanceKm(null, { latitude: -6.2, longitude: 106.8 }), null);
});

const branches = [
  { branchesId: 1, name: 'KC Bandung', latitude: -6.9219, longitude: 107.6071 },
  { branchesId: 2, name: 'KC Bekasi', latitude: -6.2486, longitude: 106.9919 },
  { branchesId: 3, name: 'KC Tanpa Koordinat', latitude: null, longitude: null },
  { branchesId: 4, name: 'KC Jakarta Kota', latitude: -6.1352, longitude: 106.8133 },
];

function branchService(property) {
  const calls = [];
  const service = new BranchService({
    branches: {
      list: async (filter) => {
        calls.push(filter);
        return branches.map((b) => ({ ...b }));
      },
    },
    properties: { findById: async () => property },
  });
  return { service, calls };
}

test('A2: GET /branches?propertiesId= mengurutkan cabang terdekat dulu, tanpa koordinat di akhir', async () => {
  const { service, calls } = branchService({ propertiesId: 1, latitude: -6.2383, longitude: 106.9756 });
  const result = await service.listBranches({ propertiesId: 1, pageSize: 3 });
  assert.deepEqual(result.map((b) => b.name), ['KC Bekasi', 'KC Jakarta Kota', 'KC Bandung']);
  assert.ok(result[0].distanceKm < 3);
  // Semua cabang diambil dulu, baru dipotong sesudah diurutkan.
  assert.equal(calls[0].limit, null);

  const all = await service.listBranches({ propertiesId: 1 });
  assert.equal(all.at(-1).name, 'KC Tanpa Koordinat');
  assert.equal(all.at(-1).distanceKm, null);
});

test('A2: properti tanpa koordinat -> distanceKm null; tanpa titik asal -> daftar biasa', async () => {
  const { service } = branchService({ propertiesId: 1, latitude: null, longitude: null });
  const result = await service.listBranches({ propertiesId: 1 });
  assert.ok(result.every((b) => b.distanceKm === null));

  const plain = await service.listBranches({});
  assert.ok(plain.every((b) => !('distanceKm' in b)));

  const { service: missing } = branchService(null);
  await assert.rejects(missing.listBranches({ propertiesId: 99 }), { code: 'NOT_FOUND' });
});

// ---------------------------------------------------------------------------
// L3 keputusan pemutus (dokumen 35 §3) dan A1 kuota saat approve
// ---------------------------------------------------------------------------

function approverFakes({ unitsRemaining = 3, status = 'PENDING_APPROVAL', riskTier = 'LOW', recommendedBy = 2, moved = 1, branchesId = 1 } = {}) {
  const log = [];
  const writes = { approvals: [], history: [], transition: null };
  let current = status;
  return {
    log,
    writes,
    unitOfWork,
    applications: {
      findById: async () =>
        new Application({
          applicationsId: 1, applicationNumber: 'KPR-00001', appUsersId: 7, propertiesId: 3, branchesId, status: current,
          loanAmount: 400_000_000, interestRateSnapshot: 7.5, tenorMonths: 240, monthlyInstallment: 3_000_000,
          monthlyIncome: 15_000_000, dpPercentage: 20, propertyPriceSnapshot: 500_000_000,
        }),
      transitionStatus: async (id, from, to, decidedAt, tx, options) => {
        log.push(`status ${from}>${to}`);
        writes.transition = { decidedAt, options };
        if (moved) current = to;
        return moved;
      },
    },
    scores: { findLatestByApplication: async () => ({ riskTier }) },
    approvals: {
      create: async (data) => {
        log.push('keputusan');
        writes.approvals.push(data);
      },
      findLatestRecommendation: async () => (recommendedBy ? { reviewerId: recommendedBy, action: 'APPROVE' } : null),
    },
    statusHistory: {
      create: async (data) => {
        log.push('riwayat');
        writes.history.push(data);
      },
    },
    parameters: { get: async () => ({ dsrLimitPercent: 40, dpMaxPercent: 50 }) },
    properties: {
      lockQuota: async (id) => {
        log.push(`kunci properti ${id}`);
        return { status: 'AVAILABLE', unitQuota: 5, approvedCount: 5 - unitsRemaining, unitsRemaining };
      },
      setStatus: async (id, value) => log.push(`properti ${id} ${value}`),
    },
    auditLogs: { createMany: async (entries) => log.push(`audit ${entries.map((e) => e.field).join(',')}`) },
  };
}

const approver = (extra = {}) => user('APPROVER', 5, { branchesId: 1, ...extra });
const approve = (deps, action = 'APPROVE', notes = undefined, actor = approver()) =>
  new DecisionService(deps).decideAsApprover({ actor, applicationsId: 1, action, notes });

test('L3 APPROVE: APPROVED, plafon = pinjaman, decided_at diisi, kuota dikunci', async () => {
  const deps = approverFakes();
  const result = await approve(deps);
  assert.equal(result.status, 'APPROVED');
  assert.deepEqual(deps.log, ['kunci properti 3', 'status PENDING_APPROVAL>APPROVED', 'keputusan', 'riwayat']);
  assert.equal(deps.writes.transition.decidedAt, 'set');
  assert.equal(deps.writes.approvals[0].actorRole, 'APPROVER');
  assert.equal(deps.writes.approvals[0].approvedAmount, 400_000_000);
  assert.equal(deps.writes.approvals[0].approvedInstallment, 3_000_000);
  assert.equal(deps.writes.history[0].actorRole, 'APPROVER');
});

test('L3 REQUEST_REVISION: kembali ke UNDER_REVIEW, hitungan +1, decided_at kosong, tanpa kuota', async () => {
  const deps = approverFakes({ unitsRemaining: 0 });
  const result = await approve(deps, 'REQUEST_REVISION', 'Cek ulang slip gaji bulan Oktober');
  assert.equal(result.status, 'UNDER_REVIEW');
  assert.deepEqual(deps.log, ['status PENDING_APPROVAL>UNDER_REVIEW', 'keputusan', 'riwayat']);
  assert.equal(deps.writes.transition.decidedAt, 'clear');
  assert.equal(deps.writes.transition.options.incrementApproverRevision, true);
});

test('L3 REJECT: REJECTED dengan saran, tanpa memeriksa kuota', async () => {
  const deps = approverFakes({ unitsRemaining: 0 });
  const result = await approve(deps, 'REJECT', 'DSR terlalu tinggi');
  assert.equal(result.status, 'REJECTED');
  assert.ok(!deps.log.includes('kunci properti 3'));
  assert.equal(deps.writes.transition.decidedAt, 'set');
  assert.ok(Array.isArray(deps.writes.approvals[0].suggestions));
});

test('L3: risiko HIGH disetujui tanpa catatan -> 400 field notes; LOW boleh tanpa catatan', async () => {
  const high = approverFakes({ riskTier: 'HIGH' });
  await assert.rejects(approve(high), (error) => {
    assert.equal(error.code, 'VALIDATION_FAILED');
    assert.equal(error.details[0].field, 'notes');
    return true;
  });
  assert.deepEqual(high.log, []);
  await approve(approverFakes({ riskTier: 'HIGH' }), 'APPROVE', 'Agunan tambahan sudah ada');
});

test('L3: hanya dari PENDING_APPROVAL (409), cabang lain 404, sebelum menulis apa pun', async () => {
  for (const status of ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'AKAD_SCHEDULED']) {
    const deps = approverFakes({ status });
    await assert.rejects(approve(deps), (error) => {
      assert.equal(error.code, 'INVALID_STATE_TRANSITION');
      assert.equal(error.message, 'Pengajuan ini tidak sedang menunggu keputusan pemutus.');
      return true;
    }, status);
    assert.deepEqual(deps.log, []);
  }
  const other = approverFakes({ branchesId: 2 });
  await assert.rejects(approve(other), { code: 'NOT_FOUND' });
  assert.deepEqual(other.log, []);
});

test('L3: pemutus yang juga analis pemberi rekomendasi -> 403 SAME_REVIEWER', async () => {
  const deps = approverFakes({ recommendedBy: 5 });
  await assert.rejects(approve(deps), { code: 'SAME_REVIEWER' });
  assert.deepEqual(deps.log, []);
});

test('L3: dua pemutus bersamaan -> yang kalah 409 dan tidak menulis keputusan', async () => {
  const deps = approverFakes({ moved: 0 });
  await assert.rejects(approve(deps), (error) => {
    assert.equal(error.code, 'INVALID_STATE_TRANSITION');
    assert.match(error.message, /sudah diputus pemutus lain/);
    return true;
  });
  assert.ok(!deps.log.includes('keputusan'));
});

test('A1: approve pemutus ditolak UNIT_QUOTA_EXHAUSTED bila sisa unit 0, sebelum status berubah', async () => {
  const deps = approverFakes({ unitsRemaining: 0 });
  await assert.rejects(approve(deps), (error) => {
    assert.equal(error.code, 'UNIT_QUOTA_EXHAUSTED');
    assert.deepEqual(error.details, { propertiesId: 3, unitQuota: 5, unitsRemaining: 0 });
    return true;
  });
  assert.deepEqual(deps.log, ['kunci properti 3']);
});

test('A1: unit terakhir disetujui -> properti SOLD dan tercatat di audit, dalam transaksi yang sama', async () => {
  const deps = approverFakes({ unitsRemaining: 1 });
  await approve(deps);
  assert.deepEqual(deps.log, [
    'kunci properti 3',
    'status PENDING_APPROVAL>APPROVED',
    'properti 3 SOLD',
    'audit status',
    'keputusan',
    'riwayat',
  ]);
});

// ---------------------------------------------------------------------------
// D: tanggal efektif produk bunga
// ---------------------------------------------------------------------------

test('D: produk bunga dengan effective_date besok belum bisa dipakai dan tidak ditawarkan', async () => {
  const tomorrow = wibDatePlusDays(1);
  const rates = {
    findById: async () => ({
      ratesId: 1, rateName: 'Fix 5 Th', isActive: true, minTenorMonths: 12, maxTenorMonths: 360,
      effectiveDate: tomorrow,
    }),
  };
  await assert.rejects(loadActiveRate(rates, 1, 240), { code: 'BUSINESS_RULE_VIOLATED' });

  const today = { ...(await rates.findById()), effectiveDate: wibDatePlusDays(0) };
  assert.equal((await loadActiveRate({ findById: async () => today }, 1, 240)).ratesId, 1);

  const calls = [];
  const service = new RateService({ rates: { list: async (filter) => calls.push(filter) } });
  await service.listRates({ actor: user('NASABAH') });
  await service.listRates({ includeInactive: true, actor: user('ADMIN') });
  assert.deepEqual(calls, [
    { includeInactive: false, effectiveBefore: wibDatePlusDays(1) },
    { includeInactive: true, effectiveBefore: undefined },
  ]);
});

test('ADM-025: produk bunga baru tanpa effectiveDate disimpan dengan tanggal WIB hari ini', async () => {
  const created = [];
  const service = new RateService({
    rates: { create: async (data) => (created.push(data), { ratesId: 9, ...data }) },
  });
  const base = { rateName: 'KPR Uji', interestRate: 6.5, minTenorMonths: 12, maxTenorMonths: 360 };
  await service.createRate({ ...base, actor: user('ADMIN') });
  await service.createRate({ ...base, effectiveDate: '2027-01-05', actor: user('ADMIN') });
  assert.equal(created[0].effectiveDate, wibDatePlusDays(0));
  assert.equal(created[1].effectiveDate, '2027-01-05');
});

// ---------------------------------------------------------------------------
// B1 konfirmasi wondr sebelum pengajuan
// ---------------------------------------------------------------------------

function preConfirmationStore() {
  const rows = new Map();
  let seq = 0;
  const store = {
    dbNow: 0,
    rows,
    async create({ confirmationId, applicationsId = null, appUsersId, channel, status, ttlSeconds }) {
      const id = confirmationId ?? `cf-${++seq}`;
      rows.set(id, {
        confirmationId: id, applicationsId, appUsersId, channel, status,
        expiresAt: store.dbNow + ttlSeconds * 1000,
        decidedAt: status === 'PENDING' ? null : store.dbNow,
      });
      return { ...rows.get(id) };
    },
    async findById(id) {
      return rows.has(id) ? { ...rows.get(id) } : null;
    },
    async expireDueForUser(appUsersId) {
      for (const r of rows.values()) {
        if (r.appUsersId === appUsersId && !r.applicationsId && r.status === 'PENDING' && r.expiresAt <= store.dbNow) {
          Object.assign(r, { status: 'EXPIRED', decidedAt: r.expiresAt });
        }
      }
    },
    async approvePendingForUser(appUsersId) {
      for (const r of rows.values()) {
        if (r.appUsersId === appUsersId && !r.applicationsId && r.status === 'PENDING' && r.expiresAt > store.dbNow) {
          Object.assign(r, { status: 'APPROVED', decidedAt: store.dbNow });
        }
      }
    },
    async consume({ confirmationId, appUsersId, applicationsId, useWindowSeconds }) {
      const r = rows.get(confirmationId);
      const fresh = r && r.decidedAt !== null && r.decidedAt > store.dbNow - useWindowSeconds * 1000;
      if (!r || r.appUsersId !== appUsersId || r.applicationsId || r.status !== 'APPROVED' || !fresh) return 0;
      r.applicationsId = applicationsId;
      return 1;
    },
  };
  return store;
}

const INPUT = {
  propertiesId: 3,
  ratesId: 1,
  branchesId: 1,
  tenorMonths: 240,
  dpPercentage: 20,
  dpSource: 'TABUNGAN',
  monthlyIncome: 25_000_000,
  existingInstallment: 0,
  birthDate: '1990-01-01',
  maritalStatus: 'MENIKAH',
  address: 'Jl. Melati Raya No. 10, Bekasi',
  employmentStatus: 'KARYAWAN_TETAP',
  companyName: 'PT Contoh',
  employmentDurationMonths: 60,
  statementsAccepted: true,
};

function applicationService(store, { requireConfirmation = false, property = {} } = {}) {
  const created = [];
  const service = new ApplicationService({
    applications: {
      findActiveByUser: async () => null,
      nextApplicationNumber: async () => 'KPR-2026-0001',
      create: async (data) => {
        created.push(data);
        return { applicationsId: 50, applicationNumber: data.applicationNumber, status: data.status };
      },
    },
    properties: {
      findById: async () => ({
        propertiesId: 3, price: 500_000_000, status: 'AVAILABLE', developerActive: true,
        unitQuota: null, unitsRemaining: null, ...property,
      }),
    },
    rates: {
      findById: async () => ({ ratesId: 1, rateName: 'Fix', interestRate: 7.5, isActive: true, minTenorMonths: 12, maxTenorMonths: 360 }),
    },
    statusHistory: { create: async () => {} },
    documents: {},
    confirmations: store,
    unitOfWork,
    parameters: staticParameters(),
    requireConfirmation,
  });
  return { service, created };
}

const nasabah = user('NASABAH', 1, { dataConsentAt: '2026-12-01T00:00:00Z' });

test('B1: konfirmasi PIN sebelum pengajuan dipakai sekali oleh POST /applications', async () => {
  const store = preConfirmationStore();
  const { service } = applicationService(store, { requireConfirmation: true });

  const confirmation = await service.requestPreConfirmation({
    actor: nasabah, channel: 'WONDR_PIN', wondrConfirmationToken: 'dummy-token',
  });
  assert.equal(confirmation.status, 'APPROVED');
  assert.equal(confirmation.applicationsId, null);
  assert.match(confirmation.confirmationId, /^cf-[0-9a-f-]{36}$/);

  const created = await service.createApplication({
    actor: nasabah, input: { ...INPUT, confirmationId: confirmation.confirmationId },
  });
  assert.equal(created.applicationsId, 50);
  assert.equal((await service.getPreConfirmation({ actor: nasabah, confirmationId: confirmation.confirmationId })).applicationsId, 50);

  // Dipakai lagi -> USED.
  await assert.rejects(
    service.createApplication({ actor: nasabah, input: { ...INPUT, confirmationId: confirmation.confirmationId } }),
    (error) => error.code === 'CONFIRMATION_NOT_APPROVED' && error.details.status === 'USED'
  );
});

test('B1: PENDING, EXPIRED, milik orang lain, dan wajib-tapi-kosong ditolak dengan kode jelas', async () => {
  const store = preConfirmationStore();
  const { service } = applicationService(store, { requireConfirmation: true });
  const reason = (status) => (error) => error.code === 'CONFIRMATION_NOT_APPROVED' && error.details.status === status;

  await assert.rejects(service.createApplication({ actor: nasabah, input: INPUT }), { code: 'CONFIRMATION_REQUIRED' });

  const push = await service.requestPreConfirmation({ actor: nasabah, channel: 'WONDR_PUSH' });
  assert.equal(push.status, 'PENDING');
  await assert.rejects(
    service.createApplication({ actor: nasabah, input: { ...INPUT, confirmationId: push.confirmationId } }),
    reason('PENDING')
  );

  store.dbNow += 121_000; // lewat TTL 120 detik
  await assert.rejects(
    service.createApplication({ actor: nasabah, input: { ...INPUT, confirmationId: push.confirmationId } }),
    reason('EXPIRED')
  );

  const other = user('NASABAH', 2, { dataConsentAt: '2026-12-01T00:00:00Z' });
  const pin = await service.requestPreConfirmation({ actor: nasabah, channel: 'WONDR_PIN', wondrConfirmationToken: 't' });
  await assert.rejects(
    service.createApplication({ actor: other, input: { ...INPUT, confirmationId: pin.confirmationId } }),
    reason('NOT_FOUND')
  );
  await assert.rejects(service.getPreConfirmation({ actor: other, confirmationId: pin.confirmationId }), { code: 'NOT_FOUND' });

  // APPROVED tapi lewat jendela pakai 10 menit.
  store.dbNow += 601_000;
  await assert.rejects(
    service.createApplication({ actor: nasabah, input: { ...INPUT, confirmationId: pin.confirmationId } }),
    reason('EXPIRED')
  );
});

test('B1: PIN menyetujui push yang masih menunggu; tanpa kewajiban, pengajuan tanpa confirmationId tetap jalan', async () => {
  const store = preConfirmationStore();
  const { service } = applicationService(store);

  const push = await service.requestPreConfirmation({ actor: nasabah, channel: 'WONDR_PUSH' });
  await service.requestPreConfirmation({ actor: nasabah, channel: 'WONDR_PIN', wondrConfirmationToken: 't' });
  assert.equal((await service.getPreConfirmation({ actor: nasabah, confirmationId: push.confirmationId })).status, 'APPROVED');

  const created = await service.createApplication({ actor: nasabah, input: INPUT });
  assert.equal(created.applicationsId, 50);
  assert.equal(createApplication.safeParse({ ...INPUT, confirmationId: 'x'.repeat(41) }).success, false);
});

test('A1: pengajuan baru ditolak bila unit habis; properti developer nonaktif tidak tersedia', async () => {
  const { service } = applicationService(preConfirmationStore(), { property: { unitQuota: 2, unitsRemaining: 0 } });
  await assert.rejects(service.createApplication({ actor: nasabah, input: INPUT }), { code: 'UNIT_QUOTA_EXHAUSTED' });

  const { service: inactive } = applicationService(preConfirmationStore(), { property: { developerActive: false } });
  await assert.rejects(inactive.createApplication({ actor: nasabah, input: INPUT }), { code: 'BUSINESS_RULE_VIOLATED' });
});

test('STF-025: dokumen yang diminta diperbaiki ditandai, status verifikasinya tetap', () => {
  const requests = [{ docType: 'NPWP', reason: 'Foto buram', requestedAt: '2026-12-22T03:00:00Z' }];
  const docs = [
    { documentsId: 1, docType: 'KTP', verificationStatus: 'VERIFIED', uploadedAt: '2026-12-21T01:00:00Z' },
    { documentsId: 2, docType: 'NPWP', verificationStatus: 'VERIFIED', uploadedAt: '2026-12-21T01:00:00Z' },
  ];
  const [ktp, npwp] = documentsView(docs, requests);
  assert.equal(ktp.revisionRequested, false);
  assert.deepEqual(
    { status: npwp.verificationStatus, flag: npwp.revisionRequested, reason: npwp.revisionReason },
    { status: 'VERIFIED', flag: true, reason: 'Foto buram' }
  );

  // Sesudah diunggah ulang: versi lama tidak lagi terbaru, versi baru tidak ditandai.
  const reuploaded = documentsView(
    [
      { ...docs[1], isLatest: false },
      { documentsId: 3, docType: 'NPWP', verificationStatus: 'PENDING', uploadedAt: '2026-12-22T04:00:00Z' },
    ],
    requests
  );
  assert.deepEqual(reuploaded.map((doc) => doc.revisionRequested), [false, false]);
});
