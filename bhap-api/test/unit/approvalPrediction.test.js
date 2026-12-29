import test from 'node:test';
import assert from 'node:assert/strict';

import { predictApproval, MIN_HISTORY_SAMPLE } from '../../src/rules/approvalPrediction.js';
import { buildPreliminaryReview } from '../../src/rules/preliminaryReview.js';
import ScoringService from '../../src/services/scoringService.js';
import Application from '../../src/models/Application.js';
import { staticParameters } from '../../src/services/simulationParameterService.js';

const FORM = {
  monthlyInstallment: 3_000_000,
  existingInstallment: 0,
  monthlyIncome: 25_000_000,
  dpPercentage: 30,
  employmentStatus: 'KARYAWAN_TETAP',
  employmentDurationMonths: 60,
  ageYears: 32,
  dsrLimitPercent: 40,
  ruleVersion: 'v1.0',
};
const review = (patch = {}) => buildPreliminaryReview({ ...FORM, ...patch });

test('tier LOW/MEDIUM/HIGH dipetakan ke tiga hasil prediksi', () => {
  assert.equal(predictApproval({ status: 'SUBMITTED', review: review() }).outcome, 'LIKELY_APPROVED');
  assert.equal(
    predictApproval({ status: 'SUBMITTED', review: review({ dpPercentage: 15, employmentStatus: 'WIRASWASTA', employmentDurationMonths: 12 }) }).outcome,
    'NEEDS_CONSIDERATION'
  );
  assert.equal(
    predictApproval({ status: 'SUBMITTED', review: review({ monthlyInstallment: 12_000_000 }) }).outcome,
    'UNLIKELY_APPROVED'
  );
});

test('skor resmi mengalahkan perkiraan form', () => {
  const p = predictApproval({ status: 'UNDER_REVIEW', review: review(), officialScore: { riskTier: 'HIGH' } });
  assert.equal(p.basis, 'OFFICIAL_SCORE');
  assert.equal(p.estimatedRiskTier, 'HIGH');
  assert.equal(p.outcome, 'UNLIKELY_APPROVED');
});

test('riwayat hanya ditampilkan bila sampel cukup', () => {
  const few = predictApproval({ status: 'SUBMITTED', review: review(), tierStats: { approved: 3, rejected: 0 } });
  assert.equal(few.history.approvalRatePercent, null);
  assert.equal(few.history.sampleSize, 3);
  assert.doesNotMatch(few.summary, /disetujui\.$/);

  const enough = predictApproval({ status: 'SUBMITTED', review: review(), tierStats: { approved: 9, rejected: 3 } });
  assert.ok(12 >= MIN_HISTORY_SAMPLE);
  assert.equal(enough.history.approvalRatePercent, 75);
  assert.match(enough.summary, /Dari 12 pengajuan .* 75% disetujui/);
});

test('pengajuan yang sudah diputuskan mengembalikan hasil sebenarnya', () => {
  const p = predictApproval({ status: 'REJECTED', review: review() });
  assert.equal(p.outcome, 'REJECTED');
  assert.equal(p.decided, true);
  assert.equal(p.label, 'Pengajuan ditolak');
  assert.match(p.disclaimer, /hasil keputusan petugas/);
});

test('pengajuan ditolak dengan DSR di atas batas tetap mendapat saran untuk mengajukan ulang', () => {
  const p = predictApproval({
    status: 'REJECTED',
    review: review({ monthlyInstallment: 12_000_000 }),
    improvementTips: ['Naikkan DP ke 40%'],
  });
  assert.ok(p.improvementTips.includes('Naikkan DP ke 40%'));
});

test('saran tambahan hanya dipakai bila DSR melewati batas', () => {
  const tips = ['Naikkan DP ke 40%'];
  const over = predictApproval({ status: 'SUBMITTED', review: review({ monthlyInstallment: 12_000_000 }), improvementTips: tips });
  assert.ok(over.improvementTips.includes('Naikkan DP ke 40%'));
  const fine = predictApproval({ status: 'SUBMITTED', review: review(), improvementTips: tips });
  assert.deepEqual(fine.improvementTips, []);
});

test('kekuatan dan perhatian dipisah dari tingkat faktor', () => {
  const p = predictApproval({ status: 'SUBMITTED', review: review({ dpPercentage: 20 }) });
  assert.equal(p.strengths.length, 4);
  assert.equal(p.concerns.length, 1);
  assert.match(p.concerns[0], /DP 20%/);
});

function service({ status = 'SUBMITTED', score = null, stats = {}, insight = null } = {}) {
  return new ScoringService({
    applications: {
      findById: async () =>
        new Application({
          applicationsId: 50, applicationNumber: 'KPR-00050', appUsersId: 7, propertiesId: 3, status,
          submittedAt: '2026-12-15T03:00:00Z', birthDate: '1990-01-01', tenorMonths: 240,
          propertyPriceSnapshot: 500_000_000, interestRateSnapshot: 7.5,
          monthlyInstallment: 3_000_000, existingInstallment: 0, monthlyIncome: 25_000_000,
          dpPercentage: 30, employmentStatus: 'KARYAWAN_TETAP', employmentDurationMonths: 60,
        }),
    },
    scores: { findLatestByApplication: async () => score, decisionStatsByTier: async () => stats },
    parameters: staticParameters(),
    ruleVersion: 'v1.0',
    creditInsightService: insight,
  });
}
const owner = { appUsersId: 7, role: 'NASABAH', canSeeAllApplications: () => false };
const staff = { appUsersId: 2, role: 'STAFF', canSeeAllApplications: () => true, isOfficer: () => true };

test('nasabah: prediksi tanpa angka skor, staff dengan angka skor', async () => {
  const mine = await service().predictApplication({ actor: owner, applicationsId: 50 });
  assert.equal(mine.prediction.outcome, 'LIKELY_APPROVED');
  assert.equal(mine.review.estimatedScore, undefined);
  assert.equal(mine.officialScore, null);
  assert.equal(mine.narrative, null);

  const theirs = await service({
    score: { score: 88, riskTier: 'LOW', breakdown: { dsrRatio: 12 }, ruleVersion: 'v1.0' },
  }).predictApplication({ actor: staff, applicationsId: 50 });
  assert.equal(theirs.review.estimatedScore, 100);
  assert.equal(theirs.officialScore.score, 88);
  assert.equal(theirs.prediction.basis, 'OFFICIAL_SCORE');
});

test('pengajuan milik orang lain -> 404', async () => {
  const stranger = { appUsersId: 99, role: 'NASABAH', canSeeAllApplications: () => false };
  await assert.rejects(service().predictApplication({ actor: stranger, applicationsId: 50 }), { code: 'NOT_FOUND' });
});

test('narasi AI opsional; gagal tidak menggagalkan prediksi', async () => {
  let input;
  const ok = service({ insight: { summarizeForApplicant: async (i) => { input = i; return { narrative: 'Ringkasan.' }; } } });
  const withText = await ok.predictApplication({ actor: owner, applicationsId: 50, narrative: true });
  assert.equal(withText.narrative, 'Ringkasan.');
  assert.equal(input.review.estimatedScore, undefined);

  const without = await ok.predictApplication({ actor: owner, applicationsId: 50 });
  assert.equal(without.narrative, null);

  const broken = service({ insight: { summarizeForApplicant: async () => { throw new Error('quota'); } } });
  const fallback = await broken.predictApplication({ actor: owner, applicationsId: 50, narrative: true });
  assert.equal(fallback.narrative, null);
  assert.equal(fallback.prediction.outcome, 'LIKELY_APPROVED');
});

test('prediksi: data form belum lengkap (penghasilan 0) -> aturan bisnis, bukan 500', async () => {
  const { default: logger } = await import('../../src/utils/logger.js');
  const { mock } = await import('node:test');
  const warn = mock.method(logger, 'warn', () => {});
  const svc = service();
  const original = svc.applications.findById;
  svc.applications.findById = async () => Object.assign(await original(), { monthlyIncome: 0 });
  await assert.rejects(svc.predictApplication({ actor: owner, applicationsId: 50 }),
    (e) => e.code === 'BUSINESS_RULE_VIOLATED' && e.details.applicationsId === 50);
  assert.equal(warn.mock.calls[0].arguments[1], 'preliminary_review_failed');
  warn.mock.restore();
});
