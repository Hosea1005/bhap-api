import test from 'node:test';
import assert from 'node:assert/strict';

import ComplianceService from '../../src/services/complianceService.js';
import { evaluateIdentity } from '../../src/rules/identityCheck.js';
import { evaluateCreditBureau } from '../../src/rules/creditBureauCheck.js';
import {
  IdentityVerificationUnavailableError,
  CreditBureauUnavailableError,
  NotFoundError,
} from '../../src/errors/index.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';

/**
 * VerifyIdentity & CheckCreditBureau: keduanya hanya membaca pengajuan yang
 * sudah ada dan memanggil service tiruan -- tidak pernah menulis apa pun ke
 * database, dan tidak pernah menyentuh angka skor kredit
 * (rules/creditScoring.js tetap satu-satunya sumber kebenaran
 * untuk itu).
 */

function fakeApplication(overrides = {}) {
  return new Application({
    applicationsId: 1,
    appUsersId: 7,
    propertiesId: 3,
    branchesId: 1,
    status: 'UNDER_REVIEW',
    monthlyInstallment: 3_000_000,
    monthlyIncome: 20_000_000,
    dpPercentage: 20,
    employmentStatus: 'KARYAWAN_TETAP',
    employmentDurationMonths: 60,
    birthDate: '1992-01-01',
    ...overrides,
  });
}

const fakeApplicant = { appUsersId: 7, name: 'Budi Santoso' };

// ---------------------------------------------------------------- domain

test('evaluateIdentity: NIK tidak ditemukan -> REVIEW_NEEDED dengan finding high', () => {
  const { findings, suggestion } = evaluateIdentity({
    dukcapil: { found: false, name: null, birthDate: null },
    application: fakeApplication(),
    applicant: fakeApplicant,
  });

  assert.equal(suggestion, 'REVIEW_NEEDED');
  assert.ok(findings.some((f) => f.field === 'nik' && f.severity === 'high'));
});

test('evaluateIdentity: nama & tanggal lahir cocok -> MATCH', () => {
  const { findings, suggestion } = evaluateIdentity({
    dukcapil: { found: true, name: 'Budi Santoso', birthDate: '1992-01-01' },
    application: fakeApplication(),
    applicant: fakeApplicant,
  });

  assert.equal(suggestion, 'MATCH');
  assert.ok(findings.every((f) => f.severity !== 'high'));
});

test('evaluateIdentity: nama berbeda dari Dukcapil -> REVIEW_NEEDED', () => {
  const { findings, suggestion } = evaluateIdentity({
    dukcapil: { found: true, name: 'Nama Lain', birthDate: '1992-01-01' },
    application: fakeApplication(),
    applicant: fakeApplicant,
  });

  assert.equal(suggestion, 'REVIEW_NEEDED');
  assert.ok(findings.some((f) => f.field === 'name' && f.severity === 'high'));
});

test('evaluateCreditBureau: tidak ada fasilitas aktif -> MATCH', () => {
  const { findings, suggestion } = evaluateCreditBureau({
    hasActiveBadDebt: false,
    worstCollectibility: null,
    activeFacilitiesCount: 0,
    asOfDate: '2026-12-01',
  });

  assert.equal(suggestion, 'MATCH');
  assert.ok(findings.some((f) => f.field === 'creditHistory'));
});

test('evaluateCreditBureau: kolektibilitas Macet (5) -> REVIEW_NEEDED', () => {
  const { findings, suggestion } = evaluateCreditBureau({
    hasActiveBadDebt: true,
    worstCollectibility: 5,
    activeFacilitiesCount: 1,
    asOfDate: '2026-12-01',
  });

  assert.equal(suggestion, 'REVIEW_NEEDED');
  assert.ok(findings.some((f) => f.field === 'collectibility' && f.severity === 'high'));
  assert.ok(findings.some((f) => f.field === 'activeBadDebt'));
});

test('evaluateCreditBureau: kolektibilitas Lancar (1) -> MATCH', () => {
  const { suggestion } = evaluateCreditBureau({
    hasActiveBadDebt: false,
    worstCollectibility: 1,
    activeFacilitiesCount: 2,
    asOfDate: '2026-12-01',
  });

  assert.equal(suggestion, 'MATCH');
});

// -------------------------------------------------------------- use cases

function fakeIdentityDeps(overrides = {}) {
  return {
    applications: { findById: async () => fakeApplication() },
    users: { findById: async () => fakeApplicant },
    identityVerificationService: {
      verifyNik: async () => ({ found: true, name: 'Budi Santoso', birthDate: '1992-01-01' }),
    },
    ...overrides,
  };
}

function fakeCreditBureauDeps(overrides = {}) {
  return {
    applications: { findById: async () => fakeApplication() },
    users: { findById: async () => fakeApplicant },
    creditBureauService: {
      checkDebtor: async () => ({
        hasActiveBadDebt: false,
        worstCollectibility: 1,
        activeFacilitiesCount: 1,
        asOfDate: '2026-12-01',
      }),
    },
    ...overrides,
  };
}

test('VerifyIdentity: tanpa identityVerificationService -> IdentityVerificationUnavailableError', async () => {
  const service = new ComplianceService(fakeIdentityDeps({ identityVerificationService: null }));
  await assert.rejects(
    () => service.verifyIdentity({ applicationsId: 1, nik: '3171234567890001' }),
    IdentityVerificationUnavailableError
  );
});

test('VerifyIdentity: pengajuan tidak ditemukan -> NotFoundError', async () => {
  const service = new ComplianceService(
    fakeIdentityDeps({ applications: { findById: async () => null } })
  );
  await assert.rejects(
    () => service.verifyIdentity({ applicationsId: 999, nik: '3171234567890001' }),
    NotFoundError
  );
});

test('VerifyIdentity: jalur sukses mengembalikan saran tanpa menulis apa pun', async () => {
  const service = new ComplianceService(fakeIdentityDeps());
  const result = await service.verifyIdentity({ applicationsId: 1, nik: '3171234567890001' });

  assert.equal(result.applicationsId, 1);
  assert.equal(result.dukcapilFound, true);
  assert.equal(result.suggestion, 'MATCH');
  assert.ok(Array.isArray(result.findings));
});

test('CheckCreditBureau: tanpa creditBureauService -> CreditBureauUnavailableError', async () => {
  const service = new ComplianceService(fakeCreditBureauDeps({ creditBureauService: null }));
  await assert.rejects(
    () => service.checkCreditBureau({ applicationsId: 1, nik: '3171234567890001' }),
    CreditBureauUnavailableError
  );
});

test('CheckCreditBureau: pengajuan tidak ditemukan -> NotFoundError', async () => {
  const service = new ComplianceService(
    fakeCreditBureauDeps({ applications: { findById: async () => null } })
  );
  await assert.rejects(
    () => service.checkCreditBureau({ applicationsId: 999, nik: '3171234567890001' }),
    NotFoundError
  );
});

test('CheckCreditBureau: jalur sukses mengembalikan saran tanpa mengubah skor', async () => {
  const service = new ComplianceService(fakeCreditBureauDeps());
  const result = await service.checkCreditBureau({ applicationsId: 1, nik: '3171234567890001' });

  assert.equal(result.applicationsId, 1);
  assert.equal(result.worstCollectibility, 1);
  assert.equal(result.suggestion, 'MATCH');
  assert.ok(Array.isArray(result.findings));
});

test('cek identitas & biro kredit: analis cabang lain -> 404 tanpa memanggil vendor', async () => {
  let calls = 0;
  const count = () => { calls += 1; throw new Error('vendor tidak boleh dipanggil'); };
  const other = new User({ appUsersId: 9, role: 'STAFF', branchesId: 2 });
  const mine = new User({ appUsersId: 2, role: 'STAFF', branchesId: 1 });
  const identity = new ComplianceService(fakeIdentityDeps({ identityVerificationService: { verifyNik: count } }));
  const bureau = new ComplianceService(fakeCreditBureauDeps({ creditBureauService: { checkDebtor: count } }));
  await assert.rejects(identity.verifyIdentity({ actor: other, applicationsId: 1, nik: '3171234567890001' }), NotFoundError);
  await assert.rejects(bureau.checkCreditBureau({ actor: other, applicationsId: 1, nik: '3171234567890001' }), NotFoundError);
  assert.equal(calls, 0);
  // Cabang sendiri lolos sampai vendor.
  await assert.rejects(identity.verifyIdentity({ actor: mine, applicationsId: 1, nik: '3171234567890001' }), /vendor tidak boleh/);
});
