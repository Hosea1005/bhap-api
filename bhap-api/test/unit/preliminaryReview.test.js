import test from 'node:test';
import assert from 'node:assert/strict';

import { buildPreliminaryReview } from '../../src/rules/preliminaryReview.js';
import { scoreApplication } from '../../src/rules/creditScoring.js';
import ApplicationService from '../../src/services/applicationService.js';
import Application from '../../src/models/Application.js';
import User from '../../src/models/User.js';
import { staticParameters } from '../../src/services/simulationParameterService.js';

const STRONG = {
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

test('ulasan awal memakai tier yang sama dengan credit scoring', () => {
  for (const input of [
    STRONG,
    { ...STRONG, dpPercentage: 15, employmentStatus: 'WIRASWASTA', employmentDurationMonths: 12 },
    { ...STRONG, monthlyInstallment: 12_000_000 },
  ]) {
    const review = buildPreliminaryReview(input);
    assert.equal(review.estimatedRiskTier, scoreApplication(input).riskTier);
    assert.equal(review.dsr.ratio, scoreApplication(input).breakdown.dsrRatio);
  }
});

test('profil kuat: semua faktor GOOD, tanpa saran, tanpa angka skor untuk nasabah', () => {
  const review = buildPreliminaryReview(STRONG);
  assert.equal(review.estimatedRiskTier, 'LOW');
  assert.deepEqual(review.factors.map((f) => f.level), ['GOOD', 'GOOD', 'GOOD', 'GOOD', 'GOOD']);
  assert.deepEqual(review.suggestions, []);
  assert.equal(review.estimatedScore, undefined);
  assert.equal(review.breakdown, undefined);
  assert.equal(review.dsr.withinLimit, true);
  assert.equal(review.dsr.maxMonthlyInstallment, 10_000_000);
  assert.match(review.disclaimer, /belum diverifikasi/);
});

test('DSR di atas batas: HIGH, faktor DSR POOR, saran memuat cicilan maksimal', () => {
  const review = buildPreliminaryReview({ ...STRONG, monthlyInstallment: 9_000_000, existingInstallment: 2_000_000 });
  assert.equal(review.estimatedRiskTier, 'HIGH');
  assert.equal(review.dsr.withinLimit, false);
  assert.equal(review.dsr.ratio, 44);
  assert.equal(review.factors[0].level, 'POOR');
  assert.equal(review.dsr.maxMonthlyInstallment, 8_000_000);
  assert.match(review.suggestions[0], /Rp8\.000\.000/);
});

test('cicilan lain sudah melewati batas: saran melunasi, bukan cicilan maksimal nol', () => {
  const review = buildPreliminaryReview({ ...STRONG, existingInstallment: 11_000_000 });
  assert.equal(review.dsr.maxMonthlyInstallment, 0);
  assert.match(review.suggestions[0], /Lunasi sebagian/);
});

test('faktor lemah diberi tingkat FAIR/POOR dan saran DP', () => {
  const review = buildPreliminaryReview({
    ...STRONG,
    dpPercentage: 10,
    employmentStatus: 'KARYAWAN_KONTRAK',
    employmentDurationMonths: 6,
    ageYears: 50,
  });
  const level = Object.fromEntries(review.factors.map((f) => [f.factor, f.level]));
  assert.deepEqual(level, {
    DSR: 'GOOD',
    EMPLOYMENT: 'POOR',
    DOWN_PAYMENT: 'POOR',
    EMPLOYMENT_DURATION: 'POOR',
    AGE: 'FAIR',
  });
  assert.ok(review.suggestions.some((s) => /DP/.test(s)));
});

test('STAFF menerima angka skor perkiraan dan rinciannya', () => {
  const review = buildPreliminaryReview({ ...STRONG, includeScore: true });
  assert.equal(review.estimatedScore, 100);
  assert.equal(review.breakdown.dsr, 35);
});

const unitOfWork = { run: (fn) => fn({}) };

function service(overrides = {}) {
  return new ApplicationService({
    applications: {
      findActiveByUser: async () => null,
      nextApplicationNumber: async () => 'KPR-2026-0001',
      create: async (data) => ({ applicationsId: 50, applicationNumber: data.applicationNumber, status: data.status, ...data }),
      findDetailById: async () => ({
        application: new Application({
          applicationsId: 50, appUsersId: 7, propertiesId: 3, status: 'SUBMITTED',
          submittedAt: '2026-12-15T03:00:00Z', birthDate: '1990-01-01',
          monthlyInstallment: 3_000_000, existingInstallment: 0, monthlyIncome: 25_000_000,
          dpPercentage: 30, employmentStatus: 'KARYAWAN_TETAP', employmentDurationMonths: 60,
        }),
        property: {},
        applicant: {},
      }),
    },
    properties: {
      findById: async () => ({ propertiesId: 3, price: 500_000_000, status: 'AVAILABLE', unitsRemaining: null }),
    },
    rates: {
      findById: async () => ({ ratesId: 1, interestRate: 7.5, isActive: true, minTenorMonths: 12, maxTenorMonths: 360 }),
    },
    statusHistory: { create: async () => {}, listByApplication: async () => [] },
    documents: { listByApplication: async () => [] },
    scores: { findLatestByApplication: async () => null },
    simulations: { listByUser: async () => ({ items: [] }) },
    unitOfWork,
    parameters: staticParameters(),
    ...overrides,
  });
}

test('I1: respons pengajuan memuat ulasan awal', async () => {
  const actor = new User({ appUsersId: 7, role: 'NASABAH', dataConsentAt: '2026-12-01T00:00:00Z' });
  const created = await service().createApplication({
    actor,
    input: {
      propertiesId: 3, ratesId: 1, branchesId: 1, tenorMonths: 240, dpPercentage: 20, dpSource: 'TABUNGAN',
      monthlyIncome: 25_000_000, existingInstallment: 0, birthDate: '1990-01-01', maritalStatus: 'MENIKAH',
      address: 'Jl. Melati Raya No. 10', employmentStatus: 'KARYAWAN_TETAP', companyName: 'PT Contoh',
      employmentDurationMonths: 60, statementsAccepted: true,
    },
  });
  assert.ok(created.preliminaryReview);
  assert.equal(created.preliminaryReview.dsr.monthlyInstallment, created.monthlyInstallment);
  assert.equal(created.preliminaryReview.estimatedScore, undefined);
});

test('I3: nasabah mendapat ulasan tanpa skor, staff dengan skor', async () => {
  const owner = { canSeeAllApplications: () => false, isStaff: () => false, appUsersId: 7, role: 'NASABAH' };
  const staff = { canSeeAllApplications: () => true, isStaff: () => true, isOfficer: () => true, appUsersId: 2, role: 'STAFF' };
  const mine = await service().getApplicationDetail({ actor: owner, id: 50 });
  assert.equal(mine.preliminaryReview.estimatedRiskTier, 'LOW');
  assert.equal(mine.preliminaryReview.estimatedScore, undefined);
  const theirs = await service().getApplicationDetail({ actor: staff, id: 50 });
  assert.equal(theirs.preliminaryReview.estimatedScore, 100);
});

test('data lama yang tidak lengkap tidak membuat detail gagal dibuka', async () => {
  const broken = service({
    applications: {
      findDetailById: async () => ({
        application: new Application({ applicationsId: 1, appUsersId: 7, propertiesId: 3, status: 'SUBMITTED', monthlyIncome: null }),
        property: {},
        applicant: {},
      }),
    },
  });
  const staff = { canSeeAllApplications: () => true, isStaff: () => true, isOfficer: () => true };
  const detail = await broken.getApplicationDetail({ actor: staff, id: 1 });
  assert.equal(detail.preliminaryReview, null);
});
