'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { DecideApplication } = require('../../src/application/use-cases/decisions');
const { RunCreditScoring } = require('../../src/application/use-cases/scoring');
const { VerifyDocument } = require('../../src/application/use-cases/documents');
const { DeleteProperty, SetPropertyStatus } = require('../../src/application/use-cases/properties');
const { GetPropertyImageFile } = require('../../src/application/use-cases/property-images');
const { GetApplicationDetail } = require('../../src/application/use-cases/applications');
const Application = require('../../src/domain/entities/Application');
const { translateOracleError } = require('../../src/infrastructure/database/oracle/oracleErrors');

/** Use case diuji dengan repository tiruan, tanpa database. */

const unitOfWork = { run: (work) => work({}) };
const actor = { appUsersId: 2 };
const ALL_DOCS = ['KTP', 'NPWP', 'SLIP_GAJI'];

function fakeApplication(status) {
  return new Application({
    applicationsId: 1,
    appUsersId: 7,
    propertiesId: 3,
    status,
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
      findById: async () => ({ documentsId: 5, applicationsId: 1 }),
      verify: async () => ({ documentsId: 5 }),
      verifiedTypes: async () => verified,
      resetVerification: async () => log.push('reset dokumen'),
    },
    scores: {
      findLatestByApplication: async () => ({ riskTier }),
      create: async (data) => {
        log.push(`skor ${data.riskTier}`);
        return data;
      },
    },
    approvals: { create: async (data) => log.push(`keputusan ${data.action}`) },
    statusHistory: { create: async (data) => log.push(`riwayat ${data.toStatus}`) },
  };
}

const decide = (deps, action, notes) =>
  new DecideApplication(deps).execute({ actor, applicationsId: 1, action, notes });

test('approve risiko HIGH tanpa catatan ditolak sebelum menulis apa pun', async () => {
  for (const notes of [undefined, '', '   ']) {
    const deps = fakes({ status: 'UNDER_REVIEW', riskTier: 'HIGH' });
    await assert.rejects(decide(deps, 'APPROVE', notes), { code: 'VALIDATION_FAILED' });
    assert.deepEqual(deps.log, []);
  }
});

test('catatan hanya wajib untuk approve risiko HIGH', async () => {
  await decide(fakes({ status: 'UNDER_REVIEW', riskTier: 'HIGH' }), 'APPROVE', 'Penghasilan tambahan');
  await decide(fakes({ status: 'UNDER_REVIEW', riskTier: 'MEDIUM' }), 'APPROVE');
  await decide(fakes({ status: 'UNDER_REVIEW', riskTier: 'HIGH' }), 'REJECT');
});

test('permintaan revisi mengulang verifikasi dokumen, keputusan lain tidak', async () => {
  const revision = fakes({ status: 'UNDER_REVIEW' });
  await decide(revision, 'REQUEST_REVISION', 'Slip gaji buram');
  assert.ok(revision.log.includes('reset dokumen'));

  const approval = fakes({ status: 'UNDER_REVIEW' });
  await decide(approval, 'APPROVE');
  assert.ok(!approval.log.includes('reset dokumen'));
});

const score = (deps) => new RunCreditScoring(deps).execute({ actor, applicationsId: 1 });

test('skor tidak bisa dihitung di luar CREDIT_SCORING dan UNDER_REVIEW', async () => {
  for (const status of ['APPROVED', 'REJECTED', 'DOCUMENT_VERIFICATION']) {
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
  new VerifyDocument(deps).execute({
    actor,
    applicationsId: 1,
    documentsId: 5,
    verificationStatus: 'VERIFIED',
  });

test('dokumen terakhir terverifikasi: skor otomatis lalu UNDER_REVIEW', async () => {
  const deps = fakes({ status: 'DOCUMENT_VERIFICATION' });
  await verify(deps);
  assert.deepEqual(deps.log, [
    'status DOCUMENT_VERIFICATION>CREDIT_SCORING',
    'riwayat CREDIT_SCORING',
    'skor LOW',
    'status CREDIT_SCORING>UNDER_REVIEW',
    'riwayat UNDER_REVIEW',
  ]);
});

test('dokumen belum lengkap: tidak ada skor maupun perpindahan status', async () => {
  const deps = fakes({ status: 'DOCUMENT_VERIFICATION', verified: ['KTP'] });
  await verify(deps);
  assert.deepEqual(deps.log, []);
});

test('verifikasi ditolak di luar tahap DOCUMENT_VERIFICATION', async () => {
  for (const status of ['UNDER_REVIEW', 'APPROVED', 'REJECTED']) {
    await assert.rejects(verify(fakes({ status })), { code: 'BUSINESS_RULE_VIOLATED' }, status);
  }
});

function propertyFakes(usage) {
  const log = [];
  return {
    log,
    unitOfWork,
    properties: {
      findById: async () => ({ propertiesId: 3 }),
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
  await assert.rejects(new DeleteProperty(deps).execute({ id: 3 }), {
    code: 'BUSINESS_RULE_VIOLATED',
  });
  assert.deepEqual(deps.log, []);
});

test('properti yang punya riwayat dinonaktifkan, bukan dihapus', async () => {
  for (const usage of [{ applications: 2 }, { simulations: 1 }]) {
    const deps = propertyFakes(usage);
    const result = await new DeleteProperty(deps).execute({ id: 3 });
    assert.equal(result.deleted, false);
    assert.deepEqual(deps.log, ['status INACTIVE']);
  }
});

test('properti yang belum pernah dipakai dihapus, berkas gagal tidak menggagalkan', async () => {
  const deps = propertyFakes({});
  const result = await new DeleteProperty(deps).execute({ id: 3 });
  assert.equal(result.deleted, true);
  assert.deepEqual(deps.log, ['hapus baris foto', 'hapus properti', 'hapus berkas a.jpg']);
});

test('INACTIVE ditolak selama ada pengajuan aktif, SOLD tetap boleh', async () => {
  const deps = propertyFakes({ activeApplications: 1 });
  const useCase = new SetPropertyStatus(deps);
  await assert.rejects(useCase.execute({ id: 3, status: 'INACTIVE' }), {
    code: 'BUSINESS_RULE_VIOLATED',
  });
  await useCase.execute({ id: 3, status: 'SOLD' });
  assert.deepEqual(deps.log, ['status SOLD']);
});

test('foto hanya bisa diambil lewat properti pemiliknya', async () => {
  const useCase = new GetPropertyImageFile({
    propertyImages: { findById: async () => ({ propertiesId: 3, url: 'a.jpg' }) },
    fileStorage: { readStream: async () => 'stream' },
  });
  await assert.rejects(useCase.execute({ propertiesId: 4, imageId: 1 }), { code: 'NOT_FOUND' });
  assert.equal((await useCase.execute({ propertiesId: 3, imageId: 1 })).stream, 'stream');
});

test('detail pengajuan memuat simulasi milik pemohon untuk properti terkait', async () => {
  let query;
  const result = await new GetApplicationDetail({
    applications: { findDetailById: async () => ({ application: fakeApplication('UNDER_REVIEW') }) },
    documents: { listByApplication: async () => [] },
    scores: { findLatestByApplication: async () => null },
    simulations: {
      listByUser: async (...args) => {
        query = args;
        return { items: ['simulasi'] };
      },
    },
  }).execute({ actor: { canSeeAllApplications: () => true }, id: 1 });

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
