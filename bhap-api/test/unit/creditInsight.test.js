import test from 'node:test';
import assert from 'node:assert/strict';

import ScoringService from '../../src/services/scoringService.js';
import { AiUnavailableError, NotFoundError, ValidationError } from '../../src/errors/index.js';
import Application from '../../src/models/Application.js';

/**
 * ExplainCreditScore & DraftDecisionNotes: keduanya hanya MEMBACA skor yang
 * sudah ada dan memanggil creditInsightService tiruan -- tidak pernah
 * menghitung skor sendiri (itu tetap tugas scoreApplication/RunCreditScoring)
 * dan tidak pernah menulis apa pun ke database.
 */

function fakeApplication(overrides = {}) {
  return new Application({
    applicationsId: 1,
    appUsersId: 7,
    propertiesId: 3,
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

function fakeScore(overrides = {}) {
  return {
    score: 78.5,
    riskTier: 'MEDIUM',
    ruleVersion: 'v1',
    breakdown: {
      dsr: 25, employment: 20, dp: 15, tenure: 15, age: 10,
      dsrRatio: 28, dsrLimitPercent: 35, overDsrLimit: false,
    },
    ...overrides,
  };
}

const staffActor = { appUsersId: 99, canSeeAllApplications: () => true };

function fakeDeps(overrides = {}) {
  return {
    applications: { findById: async () => fakeApplication() },
    scores: { findLatestByApplication: async () => fakeScore() },
    creditInsightService: {
      explainScore: async () => ({ narrative: 'Skor MEDIUM karena DSR masih di bawah batas.' }),
      draftDecisionNotes: async () => ({ draftNotes: 'Disetujui karena DSR dan masa kerja memadai.' }),
    },
    ...overrides,
  };
}

test('ExplainCreditScore: tanpa creditInsightService -> AiUnavailableError', async () => {
  const service = new ScoringService(fakeDeps({ creditInsightService: null }));
  await assert.rejects(
    () => service.explainCreditScore({ actor: staffActor, applicationsId: 1 }),
    AiUnavailableError
  );
});

test('ExplainCreditScore: pengajuan tidak ditemukan -> NotFoundError', async () => {
  const service = new ScoringService(
    fakeDeps({ applications: { findById: async () => null } })
  );
  await assert.rejects(
    () => service.explainCreditScore({ actor: staffActor, applicationsId: 999 }),
    NotFoundError
  );
});

test('ExplainCreditScore: belum ada skor -> NotFoundError', async () => {
  const service = new ScoringService(
    fakeDeps({ scores: { findLatestByApplication: async () => null } })
  );
  await assert.rejects(
    () => service.explainCreditScore({ actor: staffActor, applicationsId: 1 }),
    NotFoundError
  );
});

test('ExplainCreditScore: jalur sukses mengembalikan narasi tanpa mengubah skor', async () => {
  const service = new ScoringService(fakeDeps());
  const result = await service.explainCreditScore({ actor: staffActor, applicationsId: 1 });

  assert.equal(result.applicationsId, 1);
  assert.equal(result.score, 78.5);
  assert.equal(result.riskTier, 'MEDIUM');
  assert.equal(typeof result.narrative, 'string');
  assert.ok(result.narrative.length > 0);
});

test('DraftDecisionNotes: tanpa creditInsightService -> AiUnavailableError', async () => {
  const service = new ScoringService(fakeDeps({ creditInsightService: null }));
  await assert.rejects(
    () => service.draftDecisionNotes({ actor: staffActor, applicationsId: 1, action: 'APPROVE' }),
    AiUnavailableError
  );
});

test('DraftDecisionNotes: aksi tidak dikenal -> ValidationError', async () => {
  const service = new ScoringService(fakeDeps());
  await assert.rejects(
    () => service.draftDecisionNotes({ actor: staffActor, applicationsId: 1, action: 'HAPUS_SAJA' }),
    ValidationError
  );
});

test('DraftDecisionNotes: belum ada skor -> NotFoundError', async () => {
  const service = new ScoringService(
    fakeDeps({ scores: { findLatestByApplication: async () => null } })
  );
  await assert.rejects(
    () => service.draftDecisionNotes({ actor: staffActor, applicationsId: 1, action: 'APPROVE' }),
    NotFoundError
  );
});

test('DraftDecisionNotes: jalur sukses mengembalikan draft tanpa memutuskan apa pun', async () => {
  const service = new ScoringService(fakeDeps());
  const result = await service.draftDecisionNotes({ actor: staffActor, applicationsId: 1, action: 'APPROVE' });

  assert.equal(result.applicationsId, 1);
  assert.equal(result.action, 'APPROVE');
  assert.equal(typeof result.draftNotes, 'string');
  assert.ok(result.draftNotes.length > 0);
});
