import test from 'node:test';
import assert from 'node:assert/strict';

import AkadService from '../../src/services/akadService.js';
import ApplicationService from '../../src/services/applicationService.js';
import StatusHistoryRepository from '../../src/repositories/statusHistoryRepository.js';
import PdfKitCreditLetterRenderer from '../../src/integrations/pdf/PdfKitCreditLetterRenderer.js';
import { StatusHistory, Application as ApplicationRow } from '../../src/database/models/index.js';
import ApplicationRepository from '../../src/repositories/applicationRepository.js';
import { configurePii } from '../../src/database/pii.js';
import { akadScheduleProblem, completionProblem, sameInstant } from '../../src/rules/akadSchedule.js';
import { applicantTimeline, applicantStatusFilter } from '../../src/rules/applicantView.js';
import { letterNumberFor, formatAkadWib } from '../../src/models/akad.js';
import { scheduleAkad, updateAkad, approverDecision } from '../../src/validators/index.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';

/**
 * Dokumen 35 §12: role pemutus (APPROVER) dan Administrasi Kredit (CREDIT_ADMIN).
 * Tanpa database: repository diganti tiruan.
 */

// Senin 7 Desember 2026, 10.00 WIB.
const NOW = Date.parse('2026-12-07T10:00:00+07:00');
const unitOfWork = { run: (work) => work({}) };

const adk = new User({ appUsersId: 30, name: 'Sinta', email: 'adk@x.id', role: 'CREDIT_ADMIN', branchesId: 1 });
const owner = new User({ appUsersId: 7, name: 'Bayu', email: 'bayu@x.id', role: 'NASABAH' });

// ---------------------------------------------------------------------------
// Aturan waktu akad (R1/R2)
// ---------------------------------------------------------------------------

test('R1 aturan waktu: H+3 tanggal WIB, Senin-Jumat, 08.00-15.00 WIB (15.00 tepat boleh)', () => {
  const now = new Date(NOW);
  const cases = [
    ['2026-12-09T10:00:00+07:00', 'Jadwal akad minimal 3 hari dari hari ini.'], // H+2
    ['2026-12-10T10:00:00+07:00', null], // H+3, Kamis
    ['2026-12-12T10:00:00+07:00', 'Akad hanya bisa dijadwalkan Senin sampai Jumat.'], // Sabtu
    ['2026-12-14T07:59:00+07:00', 'Akad hanya bisa dijadwalkan pukul 08.00 sampai 15.00 WIB.'],
    ['2026-12-14T08:00:00+07:00', null],
    ['2026-12-14T15:00:00+07:00', null],
    ['2026-12-14T15:00:30+07:00', 'Akad hanya bisa dijadwalkan pukul 08.00 sampai 15.00 WIB.'],
    ['2026-12-14T15:01:00+07:00', 'Akad hanya bisa dijadwalkan pukul 08.00 sampai 15.00 WIB.'],
    // Zona lain dihitung sebagai WIB: 01.00Z = 08.00 WIB.
    ['2026-12-14T01:00:00Z', null],
    // F01: paling lambat H+30 (tanggal WIB). H+30 = Rabu 6 Jan 2027.
    ['2027-01-06T15:00:00+07:00', null],
    ['2027-01-07T08:00:00+07:00', 'Jadwal akad paling lambat 30 hari dari hari ini.'], // H+31
    ['2027-01-06T23:30:00Z', 'Jadwal akad paling lambat 30 hari dari hari ini.'], // 06.30 WIB 7 Jan
  ];
  for (const [at, expected] of cases) {
    assert.equal(akadScheduleProblem(new Date(at), now), expected, at);
  }
  // H+3 dihitung per tanggal WIB, bukan 72 jam: Senin 23.00 WIB -> Kamis 08.00 boleh.
  assert.equal(akadScheduleProblem(new Date('2026-12-10T08:00:00+07:00'), new Date('2026-12-07T23:00:00+07:00')), null);
  assert.ok(sameInstant('2026-12-14T10:00:00+07:00', '2026-12-14T03:00:00.000Z'));
});

test('R2 COMPLETE: boleh sejak tanggal akad (WIB), sebelumnya ditolak', () => {
  const at = new Date('2026-12-14T14:00:00+07:00');
  assert.equal(completionProblem(at, new Date('2026-12-14T08:00:00+07:00')), null);
  assert.equal(completionProblem(at, new Date('2026-12-15T08:00:00+07:00')), null);
  assert.match(completionProblem(at, new Date('2026-12-13T23:59:00+07:00')), /mulai Senin, 14 Desember 2026/);
});

test('nomor SPK dan format waktu akad', () => {
  assert.equal(letterNumberFor('KPR-2026-00012', 'KPR'), 'SPK-2026-00012');
  assert.equal(letterNumberFor('UJI-00012', 'KPR'), 'SPK-UJI-00012');
  assert.equal(formatAkadWib('2026-12-14T03:00:00Z'), 'Senin, 14 Desember 2026 pukul 10.00 WIB');
});

// ---------------------------------------------------------------------------
// Validasi body
// ---------------------------------------------------------------------------

test('validasi: L3 catatan per aksi, R1 waktu wajib berzona, R2 union aksi', () => {
  assert.equal(approverDecision.safeParse({ action: 'APPROVE' }).success, true);
  assert.equal(approverDecision.safeParse({ action: 'REQUEST_REVISION', notes: 'cek ulang' }).success, false);
  assert.equal(approverDecision.safeParse({ action: 'REQUEST_REVISION', notes: 'cek ulang slip' }).success, true);
  assert.equal(approverDecision.safeParse({ action: 'REJECT', notes: 'DSR' }).success, false);

  const r1 = { scheduledAt: '2026-12-14T10:00:00+07:00', branchesId: 1, notaryName: 'Notaris A', notes: 'Bawa KTP asli' };
  assert.equal(scheduleAkad.safeParse(r1).success, true);
  assert.equal(scheduleAkad.safeParse({ ...r1, scheduledAt: '2026-12-14T10:00:00' }).success, false);
  assert.equal(scheduleAkad.safeParse({ ...r1, notes: 'abc' }).success, false);

  assert.equal(updateAkad.safeParse({ action: 'COMPLETE' }).success, true);
  assert.equal(updateAkad.safeParse({ action: 'RESCHEDULE', ...r1 }).success, false); // tanpa reason
  assert.equal(updateAkad.safeParse({ action: 'RESCHEDULE', reason: 'Nasabah sakit', ...r1 }).success, true);
  assert.equal(updateAkad.safeParse({ action: 'CANCEL' }).success, false);
});

// ---------------------------------------------------------------------------
// AkadService R1-R4
// ---------------------------------------------------------------------------

function akadFakes({ status = 'APPROVED', branchesId = 1, schedules = [], letters = [], moved = 1, branchActive = true } = {}) {
  const log = [];
  const state = { status, schedules: [...schedules], letters: [...letters], history: [], files: [], removed: [] };
  let nextId = 100;
  const deps = {
    log,
    state,
    unitOfWork,
    now: () => NOW,
    numberPrefix: 'KPR',
    applications: {
      findById: async () =>
        new Application({
          applicationsId: 1, applicationNumber: 'KPR-2026-00012', appUsersId: 7, propertiesId: 3, branchesId,
          status: state.status, loanAmount: 400_000_000, monthlyInstallment: 3_200_000, tenorMonths: 240,
          dpPercentage: 20, interestRateSnapshot: 7.5, propertyPriceSnapshot: 500_000_000,
          decidedAt: '2026-12-01T03:00:00Z',
        }),
      findDetailById: async () => ({
        applicant: { name: 'Bayu Saputra', email: 'bayu@example.com' },
        property: { name: 'Griya Asri', area: 'Cibubur', city: 'Bekasi' },
      }),
      transitionStatus: async (id, from, to, decidedAt) => {
        log.push(`status ${from}>${to} ${decidedAt}`);
        if (moved) state.status = to;
        return moved;
      },
    },
    akadSchedules: {
      listByApplication: async () => [...state.schedules].reverse(),
      create: async (data) => {
        const row = {
          akadSchedulesId: nextId++, status: 'ACTIVE', createdAt: new Date(NOW), createdByName: 'Sinta',
          branch: { branchesId: data.branchesId, name: `KC ${data.branchesId}` }, ...data,
        };
        state.schedules.push(row);
        log.push(`jadwal baru ${row.akadSchedulesId}`);
        return row.akadSchedulesId;
      },
      closeActive: async (id, to) => {
        const row = state.schedules.find((item) => item.akadSchedulesId === id && item.status === 'ACTIVE');
        if (!row) return 0;
        row.status = to;
        log.push(`jadwal ${id} ${to}`);
        return 1;
      },
    },
    creditLetters: {
      findLatest: async () => state.letters.at(-1) ?? null,
      create: async (data) => {
        state.letters.push({ ...data, generatedAt: new Date(NOW) });
        log.push(`SPK v${data.version}`);
      },
    },
    branches: {
      findById: async (id) => ({ branchesId: id, name: `KC ${id}`, address: 'Jl. Merdeka 1', city: 'Bekasi', isActive: branchActive }),
    },
    approvals: {
      listByApplication: async () => [
        { action: 'APPROVE', actorRole: 'STAFF', approvedAmount: null, notes: 'rekomendasi internal', reviewerName: 'Analis' },
        { action: 'APPROVE', actorRole: 'APPROVER', approvedAmount: 400_000_000, approvedInstallment: 3_200_000, reviewerName: 'Ratna' },
      ],
    },
    properties: { findById: async () => ({ name: 'Griya Asri', address: 'Jl. Asri 5' }) },
    identities: { findByUserId: async () => ({ ktp: { nik: '3171000000000001' } }) },
    statusHistory: {
      create: async (data) => {
        state.history.push(data);
        log.push(`riwayat ${data.event ?? data.toStatus}`);
      },
    },
    letterRenderer: {
      render: async (letter) => {
        state.lastLetter = letter;
        return Buffer.from('%PDF-palsu');
      },
    },
    fileStorage: {
      save: async (buffer, { prefix }) => {
        const storageKey = `${prefix}.pdf`;
        state.files.push(storageKey);
        return { storageKey };
      },
      remove: async (key) => state.removed.push(key),
      readStream: async (key) => `stream:${key}`,
    },
  };
  return deps;
}

const R1_INPUT = {
  scheduledAt: new Date('2026-12-14T10:00:00+07:00'),
  branchesId: 1,
  notaryName: 'Notaris Hadi, S.H.',
  notes: 'Bawa KTP dan KK asli.',
};

test('R1: APPROVED -> AKAD_SCHEDULED, jadwal ACTIVE, SPK v1, decided_at tidak diubah', async () => {
  const deps = akadFakes();
  const result = await new AkadService(deps).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT });

  assert.deepEqual(deps.log, ['status APPROVED>AKAD_SCHEDULED keep', 'jadwal baru 100', 'SPK v1', 'riwayat AKAD_SCHEDULED']);
  assert.equal(result.status, 'AKAD_SCHEDULED');
  assert.equal(result.current.status, 'ACTIVE');
  assert.equal(result.current.notaryName, 'Notaris Hadi, S.H.');
  assert.deepEqual(result.creditLetter, { letterNumber: 'SPK-2026-00012', version: 1, generatedAt: new Date(NOW) });

  const history = deps.state.history[0];
  assert.equal(history.actorRole, 'CREDIT_ADMIN');
  assert.equal(history.notes, 'Akad Senin, 14 Desember 2026 pukul 10.00 WIB di KC 1.');
  assert.deepEqual(history.akad, { scheduledAt: R1_INPUT.scheduledAt, branchName: 'KC 1' });

  // Isi SPK: data tersamar, tanpa catatan internal analis.
  const letter = deps.state.lastLetter;
  assert.equal(letter.applicant.emailMasked, 'bay***@example.com');
  assert.ok(!letter.applicant.nikMasked.includes('3171000000000001'));
  assert.equal(letter.approvedBy.startsWith('Disetujui oleh: Ratna'), true);
  assert.equal(letter.issuedBy, 'Sinta');
  assert.ok(!JSON.stringify(letter).includes('rekomendasi internal'));
});

test('R1: urutan 404 (cabang lain) -> 409 (bukan APPROVED) -> 400 (waktu/cabang), tanpa menulis', async () => {
  const other = akadFakes({ branchesId: 2 });
  await assert.rejects(new AkadService(other).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT }), { code: 'NOT_FOUND' });

  for (const status of ['PENDING_APPROVAL', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED']) {
    const deps = akadFakes({ status });
    await assert.rejects(new AkadService(deps).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT }), { code: 'INVALID_STATE_TRANSITION' }, status);
    assert.deepEqual(deps.log, []);
  }

  const early = akadFakes();
  await assert.rejects(
    new AkadService(early).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT, scheduledAt: new Date('2026-12-09T10:00:00+07:00') }),
    (error) => {
      assert.equal(error.code, 'VALIDATION_FAILED');
      assert.equal(error.details[0].field, 'scheduledAt');
      assert.equal(error.details[0].message, 'Jadwal akad minimal 3 hari dari hari ini.');
      return true;
    }
  );
  const inactive = akadFakes({ branchActive: false });
  await assert.rejects(new AkadService(inactive).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT }), (error) =>
    error.details[0].field === 'branchesId');
  assert.deepEqual([...early.state.files, ...inactive.state.files], []);
});

test('R1: kalah balapan -> 409 dan PDF yang sudah tersimpan dihapus', async () => {
  const deps = akadFakes({ moved: 0 });
  await assert.rejects(new AkadService(deps).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT }), { code: 'INVALID_STATE_TRANSITION' });
  assert.deepEqual(deps.state.removed, deps.state.files);
  assert.equal(deps.state.files.length, 1);
});

async function scheduled() {
  const deps = akadFakes();
  const service = new AkadService(deps);
  await service.scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT });
  deps.log.length = 0;
  deps.state.history.length = 0;
  return { deps, service };
}

test('R2 RESCHEDULE: waktu sama -> aturan waktu dilewati, SPK v2, riwayat tanpa notifikasi', async () => {
  const { deps, service } = await scheduled();
  // Menjelang akad (H-1): aturan H+3 akan menolak bila waktunya berubah.
  deps.now = () => Date.parse('2026-12-13T09:00:00+07:00');
  const fresh = new AkadService(deps);
  const result = await fresh.rescheduleAkad({
    actor: adk, applicationsId: 1, ...R1_INPUT,
    scheduledAt: new Date('2026-12-14T03:00:00Z'), // waktu sama, ditulis dalam UTC
    notaryName: 'Notaris Hadi, S.H., M.Kn.', reason: 'Salah ketik gelar notaris',
  });
  assert.deepEqual(deps.log, ['jadwal 100 RESCHEDULED', 'jadwal baru 101', 'SPK v2', 'riwayat AKAD_RESCHEDULED']);
  assert.equal(result.creditLetter.version, 2);
  assert.equal(result.current.akadSchedulesId, 101);
  assert.equal(result.history[0].status, 'RESCHEDULED');
  const row = deps.state.history[0];
  assert.equal(row.fromStatus, 'AKAD_SCHEDULED');
  assert.equal(row.toStatus, 'AKAD_SCHEDULED');
  assert.equal(row.notify, false);
  assert.match(row.notes, /Alasan: Salah ketik gelar notaris/);
  void service;
});

test('R2 RESCHEDULE: waktu berubah -> aturan waktu berlaku, notifikasi dikirim', async () => {
  const { deps, service } = await scheduled();
  await assert.rejects(
    service.rescheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT, scheduledAt: new Date('2026-12-19T10:00:00+07:00'), reason: 'Nasabah sakit' }),
    { code: 'VALIDATION_FAILED' } // Sabtu
  );
  await service.rescheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT, scheduledAt: new Date('2026-12-16T13:00:00+07:00'), reason: 'Nasabah sakit' });
  assert.equal(deps.state.history.at(-1).notify, true);
  assert.equal(deps.state.letters.at(-1).version, 2);
});

test('R2 hanya saat AKAD_SCHEDULED dengan jadwal ACTIVE (409)', async () => {
  const deps = akadFakes({ status: 'APPROVED' });
  await assert.rejects(
    new AkadService(deps).rescheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT, reason: 'Nasabah sakit' }),
    { code: 'INVALID_STATE_TRANSITION' }
  );
  await assert.rejects(new AkadService(deps).completeAkad({ actor: adk, applicationsId: 1 }), { code: 'INVALID_STATE_TRANSITION' });
});

test('R2 COMPLETE: terlalu cepat 422; pada hari akad jadwal DONE dan status COMPLETED', async () => {
  const { deps, service } = await scheduled();
  await assert.rejects(service.completeAkad({ actor: adk, applicationsId: 1 }), { code: 'BUSINESS_RULE_VIOLATED' });
  assert.deepEqual(deps.log, []);

  deps.now = () => Date.parse('2026-12-14T11:00:00+07:00');
  const result = await new AkadService(deps).completeAkad({ actor: adk, applicationsId: 1 });
  assert.deepEqual(deps.log, ['jadwal 100 DONE', 'status AKAD_SCHEDULED>COMPLETED keep', 'riwayat COMPLETED']);
  assert.equal(result.status, 'COMPLETED');
  assert.equal(result.current.status, 'DONE');
});

test('R3: nasabah tanpa riwayat, alasan, dan nama petugas; belum dijadwalkan -> current null', async () => {
  const { service } = await scheduled();
  await service.rescheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT, scheduledAt: new Date('2026-12-16T13:00:00+07:00'), reason: 'Nasabah sakit' });

  const officer = await service.getAkad({ actor: adk, applicationsId: 1 });
  assert.equal(officer.history.length, 1);
  assert.equal(officer.current.reason, 'Nasabah sakit');
  assert.equal(officer.current.createdByName, 'Sinta');

  const mine = await service.getAkad({ actor: owner, applicationsId: 1 });
  assert.deepEqual(mine.history, []);
  assert.equal(mine.current.reason, null);
  assert.equal(mine.current.createdByName, null);
  assert.equal(mine.creditLetter.version, 2);

  const none = await new AkadService(akadFakes()).getAkad({ actor: owner, applicationsId: 1 });
  assert.deepEqual({ current: none.current, creditLetter: none.creditLetter, history: none.history }, { current: null, creditLetter: null, history: [] });

  const stranger = new User({ appUsersId: 8, role: 'NASABAH' });
  await assert.rejects(service.getAkad({ actor: stranger, applicationsId: 1 }), { code: 'NOT_FOUND' });
});

test('R4: SPK terbaru; belum terbit -> 404', async () => {
  const { deps, service } = await scheduled();
  const file = await service.downloadCreditLetter({ actor: owner, applicationsId: 1 });
  assert.equal(file.fileName, 'SPK-2026-00012-v1.pdf');
  assert.equal(file.mimeType, 'application/pdf');
  assert.equal(file.stream, `stream:${deps.state.files[0]}`);
  await assert.rejects(new AkadService(akadFakes()).downloadCreditLetter({ actor: owner, applicationsId: 1 }), { code: 'NOT_FOUND' });
});

test('SPK PDF: pdfkit menghasilkan PDF yang sah', async () => {
  const pdf = await new PdfKitCreditLetterRenderer().render({
    letterNumber: 'SPK-2026-00012', version: 1, applicationNumber: 'KPR-2026-00012',
    issuedAt: '7 Des 2026', validUntil: '6 Jan 2027',
    applicant: { name: 'Bayu Saputra', nikMasked: '3171********0001', emailMasked: 'bay***@example.com' },
    property: { name: 'Griya Asri', address: 'Jl. Asri 5, Bekasi', price: 'Rp500.000.000' },
    credit: { plafon: 'Rp400.000.000', downPayment: 'Rp100.000.000 (20%)', tenor: '240 bulan', interestRate: '7,5%', installment: 'Rp3.200.000' },
    akad: { when: 'Senin, 14 Desember 2026 pukul 10.00 WIB', branch: 'KC Bekasi', branchAddress: 'Jl. Merdeka 1', notary: 'Notaris Hadi' },
    notes: 'Bawa KTP asli — dan KK “asli”.',
    approvedBy: 'Disetujui oleh: Ratna',
    issuedBy: 'Sinta',
  });
  assert.ok(Buffer.isBuffer(pdf));
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pdf.length > 1000);
});

// ---------------------------------------------------------------------------
// Penyaringan untuk nasabah (35 §5)
// ---------------------------------------------------------------------------

test('timeline nasabah: tahap pemutus dan baris aktivitas tidak terlihat', () => {
  const rows = [
    { fromStatus: 'CREDIT_SCORING', toStatus: 'UNDER_REVIEW', notes: null },
    { fromStatus: 'UNDER_REVIEW', toStatus: 'PENDING_APPROVAL', notes: 'REKOMENDASI-RAHASIA' },
    { fromStatus: 'PENDING_APPROVAL', toStatus: 'UNDER_REVIEW', notes: 'CATATAN-PEMUTUS-RAHASIA' },
    { fromStatus: 'UNDER_REVIEW', toStatus: 'PENDING_APPROVAL', notes: 'REKOMENDASI-2' },
    { fromStatus: 'PENDING_APPROVAL', toStatus: 'APPROVED', notes: 'CATATAN-SETUJU-RAHASIA' },
    { fromStatus: 'AKAD_SCHEDULED', toStatus: 'AKAD_SCHEDULED', event: 'AKAD_RESCHEDULED', notes: 'Alasan internal' },
  ];
  const view = applicantTimeline(rows);
  assert.deepEqual(view.map((row) => `${row.fromStatus}>${row.toStatus}`), ['CREDIT_SCORING>UNDER_REVIEW', 'UNDER_REVIEW>APPROVED']);
  assert.ok(!JSON.stringify(view).includes('RAHASIA'));

  assert.deepEqual(applicantStatusFilter(['UNDER_REVIEW']), ['UNDER_REVIEW', 'PENDING_APPROVAL']);
  assert.deepEqual(applicantStatusFilter(['PENDING_APPROVAL']), []);
});

test('I3: catatan analis dan pemutus tidak pernah sampai ke nasabah; petugas menerimanya di internal', async () => {
  const approvals = [
    { action: 'APPROVE', actorRole: 'STAFF', notes: 'NOTE-ANALIS-UNIK-1', reviewerId: 2, reviewerName: 'Analis', approvedAmount: null, createdAt: '2026-12-01T01:00:00Z' },
    { action: 'REQUEST_REVISION', actorRole: 'APPROVER', notes: 'NOTE-PEMUTUS-UNIK-2', reviewerId: 5, reviewerName: 'Ratna', approvedAmount: null, createdAt: '2026-12-01T02:00:00Z' },
    { action: 'APPROVE', actorRole: 'STAFF', notes: 'NOTE-ANALIS-UNIK-3', reviewerId: 2, reviewerName: 'Analis', approvedAmount: null, createdAt: '2026-12-01T03:00:00Z' },
  ];
  const history = [
    { fromStatus: 'UNDER_REVIEW', toStatus: 'PENDING_APPROVAL', notes: 'NOTE-ANALIS-UNIK-3', changedAt: '2026-12-01T03:00:00Z' },
  ];
  const service = new ApplicationService({
    applications: {
      findDetailById: async () => ({
        application: new Application({
          applicationsId: 1, appUsersId: 7, propertiesId: 3, branchesId: 1, status: 'PENDING_APPROVAL',
          approverRevisionCount: 1, loanAmount: 400_000_000, monthlyIncome: 20_000_000, tenorMonths: 240,
          interestRateSnapshot: 7.5, dpPercentage: 20, propertyPriceSnapshot: 500_000_000, monthlyInstallment: 3_200_000,
        }),
        property: {},
        applicant: { appUsersId: 7, name: 'Bayu' },
      }),
    },
    documents: { listByApplication: async () => [] },
    scores: { findLatestByApplication: async () => null },
    approvals: { listByApplication: async () => approvals },
    statusHistory: { listByApplication: async () => history },
    simulations: { listByUser: async () => ({ items: [] }) },
    parameters: { get: async () => ({ dsrLimitPercent: 40, dpMinPercent: 10, dpMaxPercent: 50 }) },
  });

  const mine = await service.getApplicationDetail({ actor: owner, id: 1 });
  const json = JSON.stringify(mine);
  assert.ok(!json.includes('NOTE-'), 'catatan internal bocor ke nasabah');
  assert.ok(!json.includes('PENDING_APPROVAL'));
  assert.ok(!json.includes('approverRevisionCount'));
  assert.equal(mine.application.status, 'UNDER_REVIEW');
  assert.equal(mine.decision, null);
  assert.equal(mine.internal, undefined);

  const approverUser = new User({ appUsersId: 5, name: 'Ratna', email: 'r@x.id', role: 'APPROVER', branchesId: 1 });
  const theirs = await service.getApplicationDetail({ actor: approverUser, id: 1 });
  assert.equal(theirs.application.status, 'PENDING_APPROVAL');
  assert.equal(theirs.internal.recommendation.text, 'NOTE-ANALIS-UNIK-3');
  assert.equal(theirs.internal.approverNote.text, 'NOTE-PEMUTUS-UNIK-2');
  assert.equal(theirs.internal.approverRevisionCount, 1);
  assert.equal(theirs.internal.submittedForApprovalAt, '2026-12-01T03:00:00Z');

  const otherBranch = new User({ appUsersId: 6, name: 'x', email: 'y@x.id', role: 'APPROVER', branchesId: 2 });
  await assert.rejects(service.getApplicationDetail({ actor: otherBranch, id: 1 }), { code: 'NOT_FOUND' });
});

test('perpindahan internal (ke PENDING_APPROVAL, dikembalikan pemutus) tanpa outbox maupun inbox', async (t) => {
  t.mock.method(StatusHistory, 'create', async () => ({}));
  const sent = [];
  const repo = new StatusHistoryRepository({ outbox: { addApplicationStatusChanged: async (event) => sent.push(event) } });

  await repo.create({ applicationsId: 1, fromStatus: 'UNDER_REVIEW', toStatus: 'PENDING_APPROVAL', changedBy: 2 });
  await repo.create({ applicationsId: 1, fromStatus: 'PENDING_APPROVAL', toStatus: 'UNDER_REVIEW', changedBy: 5 });
  await repo.create({
    applicationsId: 1, fromStatus: 'AKAD_SCHEDULED', toStatus: 'AKAD_SCHEDULED', event: 'AKAD_RESCHEDULED', notify: false,
  });
  assert.deepEqual(sent, []);
  assert.equal(StatusHistory.create.mock.callCount(), 3);
});

test('F03: daftar pengajuan memuat revisionDueDate (YYYY-MM-DD atau null) untuk semua role', async (t) => {
  t.mock.method(ApplicationRow, 'count', async () => 2);
  let attributes;
  t.mock.method(ApplicationRow, 'findAll', async (options) => {
    attributes = options.attributes;
    const base = {
      applicationsId: 1, applicationNumber: 'KPR-1', submittedAt: new Date(NOW), decidedAt: null,
      loanAmount: 1, tenorMonths: 12, monthlyInstallment: 1, hasRequestedDocs: 0, akadScheduledAt: null,
      property: { name: 'P', city: 'Bekasi' }, applicant: { name: null }, branch: { name: 'KC 1' },
    };
    return [
      { ...base, status: 'DOCUMENT_REVISION', revisionDueDate: new Date('2026-12-20T00:00:00Z') },
      { ...base, applicationsId: 2, status: 'UNDER_REVIEW', revisionDueDate: null },
    ];
  });
  configurePii(Buffer.alloc(32, 7).toString('base64')); // kunci uji, bukan kunci asli
  const repo = new ApplicationRepository({ numberPrefix: 'KPR' });
  for (const officerView of [false, true]) {
    const { items } = await repo.search({ officerView }, { page: 1, pageSize: 10 });
    assert.ok(attributes.includes('revisionDueDate'));
    assert.equal(items[0].revisionDueDate, '2026-12-20');
    assert.equal(items[1].revisionDueDate, null);
  }
});

test('R1: jadwal ACTIVE kembar (unique) -> 409; gagal hapus PDF hanya dicatat', async () => {
  const { ConflictError } = await import('../../src/errors/index.js');
  const { default: logger } = await import('../../src/utils/logger.js');
  const { mock } = await import('node:test');
  const warn = mock.method(logger, 'warn', () => {});
  const deps = akadFakes();
  deps.akadSchedules.create = async () => { throw new ConflictError('DUPLICATE', 'Data dengan nilai tersebut sudah ada.'); };
  deps.fileStorage.remove = async () => { throw new Error('storage putus'); };
  await assert.rejects(new AkadService(deps).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT }), { code: 'INVALID_STATE_TRANSITION' });
  assert.equal(warn.mock.calls[0].arguments[1], 'gagal menghapus PDF SPK sesudah transaksi gagal');
  warn.mock.restore();
});

test('R1: identitas pemohon gagal dibaca -> NIK dicetak "-", SPK tetap terbit', async () => {
  const { default: logger } = await import('../../src/utils/logger.js');
  const { mock } = await import('node:test');
  const error = mock.method(logger, 'error', () => {});
  const deps = akadFakes();
  deps.identities.findByUserId = async () => { throw new Error('kunci PII salah'); };
  const result = await new AkadService(deps).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT });
  assert.equal(result.creditLetter.version, 1);
  assert.equal(deps.state.lastLetter.applicant.nikMasked, '-');
  assert.equal(error.mock.callCount(), 1);
  error.mock.restore();

  const noIdentities = akadFakes();
  delete noIdentities.identities;
  await new AkadService(noIdentities).scheduleAkad({ actor: adk, applicationsId: 1, ...R1_INPUT });
  assert.equal(noIdentities.state.lastLetter.applicant.nikMasked, '-');
});
