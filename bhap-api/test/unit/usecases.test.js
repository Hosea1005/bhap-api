import test from 'node:test';
import assert from 'node:assert/strict';

import DecisionService from '../../src/services/decisionService.js';
import ScoringService from '../../src/services/scoringService.js';
import DocumentService from '../../src/services/documentService.js';
import PropertyService from '../../src/services/propertyService.js';
import PropertyImageService from '../../src/services/propertyImageService.js';
import ApplicationService from '../../src/services/applicationService.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';
import {
  translateOracleError,
} from '../../src/database/oracleErrors.js';

/** Service diuji dengan repository tiruan, tanpa database. */

const unitOfWork = { run: (work) => work({}) };
// Analis cabang 1; pengajuan tiruan juga cabang 1.
const actor = new User({ appUsersId: 2, name: 'Analis', email: 'a@x.id', role: 'STAFF', branchesId: 1 });
const ALL_DOCS = ['KTP', 'NPWP', 'SLIP_GAJI', 'REKENING_KORAN'];

function fakeApplication(status) {
  return new Application({
    applicationsId: 1,
    appUsersId: 7,
    propertiesId: 3,
    branchesId: 1,
    status,
    loanAmount: 400_000_000,
    interestRateSnapshot: 7.5,
    tenorMonths: 240,
    monthlyInstallment: 3_000_000,
    monthlyIncome: 20_000_000,
    dpPercentage: 20,
    employmentStatus: 'KARYAWAN_TETAP',
    employmentDurationMonths: 60,
    birthDate: '1992-01-01',
  });
}

/** Mencatat semua penulisan supaya urutan dan isinya bisa diperiksa. */
function fakes({ status, riskTier = 'LOW', verified = ALL_DOCS, moved = 1 } = {}) {
  const log = [];
  return {
    log,
    unitOfWork,
    dsrLimitPercent: 35,
    ruleVersion: 'v1.0',
    applications: {
      findById: async () => fakeApplication(status),
      transitionStatus: async (id, from, to) => {
        log.push(`status ${from}>${to}`);
        return moved;
      },
    },
    documents: {
      findById: async () => ({ documentsId: 5, applicationsId: 1, docType: 'SLIP_GAJI', isLatest: true }),
      verify: async () => ({ documentsId: 5, docType: 'SLIP_GAJI' }),
      verifiedTypes: async () => verified,
    },
    scores: {
      findLatestByApplication: async () => ({ riskTier }),
      create: async (data) => {
        log.push(`skor ${data.riskTier}`);
        return data;
      },
    },
    approvals: {
      create: async (data) => log.push(`keputusan ${data.actorRole ?? '-'} ${data.action}`),
      findLatestRecommendation: async () => null,
    },
    properties: { lockQuota: async () => log.push('kunci properti') && null },
    revisionRequests: {
      createMany: async (id, docs) => log.push(`minta revisi ${docs.map((d) => d.docType).join(',')}`),
      resolveAll: async () => log.push('tutup revisi'),
    },
    statusHistory: { create: async (data) => log.push(`riwayat ${data.toStatus}`) },
  };
}

const decide = (deps, action, notes, extra = {}) =>
  new DecisionService(deps).decideApplication({ actor, applicationsId: 1, action, notes, ...extra });

test('L1 APPROVE tanpa catatan ditolak (semua tier) sebelum menulis apa pun', async () => {
  for (const notes of [undefined, '', '   ', 'abc']) {
    for (const riskTier of ['LOW', 'HIGH']) {
      const deps = fakes({ status: 'UNDER_REVIEW', riskTier });
      await assert.rejects(decide(deps, 'APPROVE', notes), (error) => {
        assert.equal(error.code, 'VALIDATION_FAILED');
        assert.equal(error.details[0].field, 'notes');
        return true;
      });
      assert.deepEqual(deps.log, []);
    }
  }
});

test('L1 APPROVE dengan catatan: PENDING_APPROVAL, tanpa plafon, tanpa kunci kuota', async () => {
  const writes = [];
  const deps = fakes({ status: 'UNDER_REVIEW' });
  deps.approvals.create = async (data) => writes.push(data);
  deps.applications.transitionStatus = async (id, from, to, decidedAt) => {
    deps.log.push(`status ${from}>${to} decided=${decidedAt}`);
    return 1;
  };
  await decide(deps, 'APPROVE', 'Penghasilan sudah dicek', { approvedAmount: 1 });
  assert.deepEqual(deps.log, ['status UNDER_REVIEW>PENDING_APPROVAL decided=clear', 'riwayat PENDING_APPROVAL']);
  assert.equal(writes[0].actorRole, 'STAFF');
  // approvedAmount dari klien lama diabaikan; rekomendasi tidak berplafon.
  assert.equal(writes[0].approvedAmount, undefined);
  assert.equal(writes[0].approvedInstallment, undefined);
});

test('permintaan revisi memindahkan ke DOCUMENT_REVISION dan mencatat dokumen yang diminta', async () => {
  const revision = fakes({ status: 'UNDER_REVIEW' });
  await decide(revision, 'REQUEST_REVISION', 'Slip gaji buram', {
    requestedDocs: [{ docType: 'SLIP_GAJI', reason: 'Slip gaji buram' }],
  });
  assert.deepEqual(revision.log, [
    'status UNDER_REVIEW>DOCUMENT_REVISION',
    'keputusan STAFF REQUEST_REVISION',
    'minta revisi SLIP_GAJI',
    'riwayat DOCUMENT_REVISION',
  ]);

  const approval = fakes({ status: 'UNDER_REVIEW' });
  await decide(approval, 'APPROVE', 'Rekomendasi setuju');
  assert.ok(!approval.log.some((line) => line.startsWith('minta revisi')));
});

test('L1 APPROVE dan REQUEST_REVISION hanya saat UNDER_REVIEW', async () => {
  for (const status of ['SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'CREDIT_SCORING',
    'PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED']) {
    for (const action of ['APPROVE', 'REQUEST_REVISION']) {
      const deps = fakes({ status });
      await assert.rejects(
        decide(deps, action, 'Catatan', { requestedDocs: [{ docType: 'KTP', reason: 'Buram' }] }),
        { code: 'INVALID_STATE_TRANSITION' },
        `${action} dari ${status}`
      );
      assert.deepEqual(deps.log, []);
    }
  }
});

test('L1 REJECT boleh dari SUBMITTED, DOCUMENT_VERIFICATION, DOCUMENT_REVISION, UNDER_REVIEW', async () => {
  for (const status of ['SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'UNDER_REVIEW']) {
    const deps = fakes({ status });
    await decide(deps, 'REJECT', 'Dokumen tidak sah');
    assert.deepEqual(deps.log, [
      `status ${status}>REJECTED`,
      'keputusan STAFF REJECT',
      'tutup revisi',
      'riwayat REJECTED',
    ]);
  }
  // Sudah di tangan pemutus, atau sudah disetujui: analis tidak bisa menolak.
  for (const status of ['CREDIT_SCORING', 'PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED']) {
    const deps = fakes({ status });
    await assert.rejects(decide(deps, 'REJECT', 'Tidak memenuhi'), { code: 'INVALID_STATE_TRANSITION' }, status);
    assert.deepEqual(deps.log, []);
  }
});

test('L1 pengajuan cabang lain dijawab 404 sebelum menulis apa pun', async () => {
  const deps = fakes({ status: 'UNDER_REVIEW' });
  const other = new User({ appUsersId: 2, name: 'x', email: 'x@y.z', role: 'STAFF', branchesId: 2 });
  await assert.rejects(
    new DecisionService(deps).decideApplication({ actor: other, applicationsId: 1, action: 'REJECT', notes: 'Tidak sah' }),
    { code: 'NOT_FOUND' }
  );
  assert.deepEqual(deps.log, []);
});

const score = (deps) => new ScoringService(deps).runCreditScoring({ actor, applicationsId: 1 });

test('skor tidak bisa dihitung di luar CREDIT_SCORING dan UNDER_REVIEW', async () => {
  for (const status of ['PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED', 'DOCUMENT_VERIFICATION']) {
    const deps = fakes({ status });
    await assert.rejects(score(deps), { code: 'INVALID_STATE_TRANSITION' }, status);
    assert.deepEqual(deps.log, []);
  }
});

test('dokumen yang belum lengkap tetap dilaporkan sebagai DOCUMENTS_INCOMPLETE', async () => {
  const deps = fakes({ status: 'DOCUMENT_VERIFICATION', verified: ['KTP'] });
  await assert.rejects(score(deps), { code: 'DOCUMENTS_INCOMPLETE' });
});

test('hitung ulang saat UNDER_REVIEW hanya menambah skor', async () => {
  const deps = fakes({ status: 'UNDER_REVIEW' });
  await score(deps);
  assert.deepEqual(deps.log, ['skor LOW']);
});

test('scoring dibatalkan bila status sudah diubah request lain', async () => {
  const deps = fakes({ status: 'CREDIT_SCORING', moved: 0 });
  await assert.rejects(score(deps), { code: 'INVALID_STATE_TRANSITION' });
});

const verify = (deps) =>
  new DocumentService(deps).verifyDocument({
    actor,
    applicationsId: 1,
    documentsId: 5,
    verificationStatus: 'VERIFIED',
  });

test('dokumen terakhir terverifikasi: skor otomatis lalu UNDER_REVIEW', async () => {
  const deps = fakes({ status: 'DOCUMENT_VERIFICATION' });
  await verify(deps);
  assert.deepEqual(deps.log, [
    'riwayat DOCUMENT_VERIFICATION',
    'status DOCUMENT_VERIFICATION>CREDIT_SCORING',
    'riwayat CREDIT_SCORING',
    'skor LOW',
    'status CREDIT_SCORING>UNDER_REVIEW',
    'riwayat UNDER_REVIEW',
  ]);
});

test('dokumen belum lengkap: hanya event verifikasi, tanpa skor maupun perpindahan status', async () => {
  const deps = fakes({ status: 'DOCUMENT_VERIFICATION', verified: ['KTP'] });
  const result = await verify(deps);
  assert.deepEqual(deps.log, ['riwayat DOCUMENT_VERIFICATION']);
  assert.equal(result.applicationStatus, 'DOCUMENT_VERIFICATION');
});

test('dokumen ditolak: permintaan revisi dan pindah ke DOCUMENT_REVISION', async () => {
  const deps = fakes({ status: 'DOCUMENT_VERIFICATION' });
  const result = await new DocumentService(deps).verifyDocument({
    actor,
    applicationsId: 1,
    documentsId: 5,
    verificationStatus: 'REJECTED',
    rejectionReason: 'Foto buram',
  });
  assert.deepEqual(deps.log, [
    'riwayat DOCUMENT_VERIFICATION',
    'minta revisi SLIP_GAJI',
    'status DOCUMENT_VERIFICATION>DOCUMENT_REVISION',
    'riwayat DOCUMENT_REVISION',
  ]);
  assert.equal(result.applicationStatus, 'DOCUMENT_REVISION');
});

test('verifikasi ditolak di luar tahap DOCUMENT_VERIFICATION', async () => {
  for (const status of ['UNDER_REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED']) {
    await assert.rejects(verify(fakes({ status })), { code: 'INVALID_STATE_TRANSITION' }, status);
  }
});

function propertyFakes(usage) {
  const log = [];
  return {
    log,
    unitOfWork,
    properties: {
      findById: async () => ({ propertiesId: 3, status: 'AVAILABLE' }),
      findDetailById: async () => ({
        propertiesId: 3,
        price: 850_000_000,
        developer: { developersId: 1, name: 'Asri Land', propertyCount: 7 },
      }),
      findUsage: async () => ({ activeApplications: 0, applications: 0, simulations: 0, ...usage }),
      setStatus: async (id, status) => log.push(`status ${status}`),
      remove: async () => log.push('hapus properti'),
    },
    propertyImages: {
      listByProperty: async () => [{ url: 'a.jpg' }, { url: '/uploads/seed-di-luar-storage.jpg' }],
      removeByProperty: async () => log.push('hapus baris foto'),
    },
    fileStorage: {
      remove: async (key) => {
        if (key.startsWith('/')) throw new Error('di luar folder penyimpanan');
        log.push(`hapus berkas ${key}`);
      },
    },
  };
}

test('hapus properti ditolak selama ada pengajuan aktif', async () => {
  const deps = propertyFakes({ activeApplications: 1, applications: 1 });
  await assert.rejects(new PropertyService(deps).deleteProperty({ id: 3 }), {
    code: 'BUSINESS_RULE_VIOLATED',
  });
  assert.deepEqual(deps.log, []);
});

test('properti yang punya riwayat dinonaktifkan, bukan dihapus', async () => {
  for (const usage of [{ applications: 2 }, { simulations: 1 }]) {
    const deps = propertyFakes(usage);
    const result = await new PropertyService(deps).deleteProperty({ id: 3 });
    assert.equal(result.deleted, false);
    assert.deepEqual(deps.log, ['status INACTIVE']);
  }
});

test('properti yang belum pernah dipakai dihapus, berkas gagal tidak menggagalkan', async () => {
  const deps = propertyFakes({});
  const result = await new PropertyService(deps).deleteProperty({ id: 3 });
  assert.equal(result.deleted, true);
  assert.deepEqual(deps.log, ['hapus baris foto', 'hapus properti', 'hapus berkas a.jpg']);
});

test('INACTIVE dan SOLD ditolak selama ada pengajuan aktif', async () => {
  const deps = propertyFakes({ activeApplications: 1 });
  const service = new PropertyService(deps);
  for (const status of ['INACTIVE', 'SOLD']) {
    await assert.rejects(service.setPropertyStatus({ id: 3, status }), {
      code: 'BUSINESS_RULE_VIOLATED',
    });
  }
  assert.deepEqual(deps.log, []);
});

test('SOLD boleh bila tidak ada pengajuan aktif (pengajuan APPROVED tidak dihitung)', async () => {
  const deps = propertyFakes({ activeApplications: 0, applications: 1 });
  await new PropertyService(deps).setPropertyStatus({ id: 3, status: 'SOLD' });
  assert.deepEqual(deps.log, ['status SOLD']);
});

test('foto hanya bisa diambil lewat properti pemiliknya', async () => {
  const service = new PropertyImageService({
    propertyImages: { findById: async () => ({ propertiesId: 3, url: 'a.jpg' }) },
    fileStorage: { readStream: async () => 'stream' },
  });
  await assert.rejects(service.getPropertyImageFile({ propertiesId: 4, imageId: 1 }), { code: 'NOT_FOUND' });
  assert.equal((await service.getPropertyImageFile({ propertiesId: 3, imageId: 1 })).stream, 'stream');
});

test('detail pengajuan memuat simulasi milik pemohon untuk properti terkait', async () => {
  let query;
  const result = await new ApplicationService({
    applications: { findDetailById: async () => ({ application: fakeApplication('UNDER_REVIEW') }) },
    documents: { listByApplication: async () => [] },
    scores: { findLatestByApplication: async () => null },
    simulations: {
      listByUser: async (...args) => {
        query = args;
        return { items: ['simulasi'] };
      },
    },
  }).getApplicationDetail({
    actor: { canSeeAllApplications: () => true, isStaff: () => false },
    id: 1,
  });

  assert.deepEqual(query.slice(0, 2), [7, { relatedPropertiesId: 3 }]);
  assert.deepEqual(result.simulations, ['simulasi']);
});

// Bentuk error asli node-oracledb: errorNum DAN code berupa string.
function oracleError(errorNum, message) {
  return Object.assign(new Error(message), { errorNum, code: `ORA-${String(errorNum).padStart(5, '0')}` });
}

test('error ORA diterjemahkan walau driver mengisi code', () => {
  const duplicate = translateOracleError(
    oracleError(1, 'ORA-00001: unique constraint (ALP_DEV.UQ_GRY_APP_USERS_EMAIL) violated')
  );
  assert.equal(duplicate.code, 'DUPLICATE');
  assert.equal(duplicate.message, 'Email tersebut sudah terdaftar.');

  assert.equal(translateOracleError(oracleError(2290, 'x')).code, 'BUSINESS_RULE_VIOLATED');
  assert.equal(translateOracleError(oracleError(2291, 'x')).code, 'VALIDATION_FAILED');
  assert.equal(translateOracleError(duplicate), duplicate);

  const unknown = oracleError(942, 'ORA-00942: table or view does not exist');
  assert.equal(translateOracleError(unknown), unknown);
});

test('L1 REQUEST_REVISION: tenggat sebelum hari ini ditolak; tanpa tenggat = +7 hari', async () => {
  const deps = fakes({ status: 'UNDER_REVIEW' });
  deps.now = () => Date.parse('2026-12-29T03:00:00Z');
  await assert.rejects(decide(deps, 'REQUEST_REVISION', 'Slip gaji buram', { requestedDocs: ['SLIP_GAJI'], dueDate: '2026-12-28' }), (error) => {
    assert.equal(error.code, 'VALIDATION_FAILED');
    assert.equal(error.details[0].field, 'dueDate');
    return true;
  });
  assert.deepEqual(deps.log, []);

  const writes = [];
  const ok = fakes({ status: 'UNDER_REVIEW' });
  ok.now = deps.now;
  ok.approvals.create = async (data) => writes.push(data);
  await decide(ok, 'REQUEST_REVISION', 'Slip gaji buram', { requestedDocs: ['SLIP_GAJI'] });
  assert.equal(writes[0].dueDate, '2027-01-05');
  assert.deepEqual(writes[0].requestedDocs, ['SLIP_GAJI']);
});

test('skor terakhir: nasabah hanya tier & DSR; belum ada skor = 404', async () => {
  const deps = fakes({ status: 'UNDER_REVIEW' });
  deps.scores.findLatestByApplication = async () => ({ scoresId: 1, score: 80, riskTier: 'LOW', breakdown: { dsrRatio: 30, dsr: 35 }, ruleVersion: 'v1.0', calculatedAt: 't' });
  const forStaff = await new ScoringService(deps).getLatestScore({ actor, applicationsId: 1 });
  assert.equal(forStaff.score, 80);
  const owner = new User({ appUsersId: (await deps.applications.findById()).appUsersId, role: 'NASABAH' });
  const forApplicant = await new ScoringService(deps).getLatestScore({ actor: owner, applicationsId: 1 });
  assert.equal(forApplicant.score, undefined);
  assert.equal(forApplicant.riskTier, 'LOW');

  deps.scores.findLatestByApplication = async () => null;
  await assert.rejects(new ScoringService(deps).getLatestScore({ actor, applicationsId: 1 }), /belum punya skor/);
  deps.applications.findById = async () => null;
  await assert.rejects(new ScoringService(deps).getLatestScore({ actor, applicationsId: 1 }), { code: 'NOT_FOUND' });
});
