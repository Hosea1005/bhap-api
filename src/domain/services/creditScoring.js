'use strict';

const { RISK_TIER, EMPLOYMENT_STATUS } = require('../constants');

/**
 * Credit scoring berbasis aturan. Fungsi murni: tidak menyentuh database,
 * tidak membaca env, tidak memakai jam. Dua pemanggilan dengan masukan yang
 * sama selalu menghasilkan skor yang sama -- syarat supaya skor bisa
 * dipertanggungjawabkan dan diuji.
 *
 * Lima komponen, total bobot 100.
 *
 *   DSR               35
 *   Status pekerjaan  20
 *   Persentase DP     20
 *   Masa kerja        15
 *   Usia              10
 *
 * Ambang DSR TIDAK ditulis sebagai angka tetap di sini. Semuanya diturunkan
 * dari satu dsrLimitPercent yang juga dipakai endpoint cek kemampuan. Kalau
 * cek kemampuan memakai 35% tapi scoring diam-diam memakai 40%, nasabah akan
 * melihat "Anda mampu" lalu ditolak oleh skor -- cara tercepat menghancurkan
 * kepercayaan pada platform seperti ini.
 */

const WEIGHTS = Object.freeze({
  dsr: 35,
  employment: 20,
  dp: 20,
  tenure: 15,
  age: 10,
});

// Nilai penuh untuk DSR diberikan sampai 70% dari batas. Di atas batas,
// komponen ini bernilai nol dan tier ditahan di HIGH (lihat scoreApplication).
const DSR_COMFORT_RATIO = 0.7;

const EMPLOYMENT_FACTOR = Object.freeze({
  [EMPLOYMENT_STATUS.KARYAWAN_TETAP]: 1.0,
  [EMPLOYMENT_STATUS.PROFESIONAL]: 0.8,
  [EMPLOYMENT_STATUS.WIRASWASTA]: 0.6,
  [EMPLOYMENT_STATUS.KARYAWAN_KONTRAK]: 0.4,
});

const DP_FULL_PERCENT = 30;
const DP_MIN_PERCENT = 10;
const TENURE_FULL_MONTHS = 36;
const AGE_PRIME_MIN = 25;
const AGE_PRIME_MAX = 45;
const AGE_FALLOFF_YEARS = 10;

/** Rasio cicilan terhadap penghasilan, dalam persen. */
function debtServiceRatio({ monthlyInstallment, existingInstallment = 0, monthlyIncome }) {
  if (!(monthlyIncome > 0)) {
    throw new TypeError('monthlyIncome harus lebih besar dari nol.');
  }
  return ((monthlyInstallment + existingInstallment) / monthlyIncome) * 100;
}

/** Cicilan maksimum yang masih di dalam batas DSR. Nol kalau sudah terlampaui. */
function maxInstallmentWithinDsr({ monthlyIncome, existingInstallment = 0, dsrLimitPercent }) {
  const ceiling = (monthlyIncome * dsrLimitPercent) / 100;
  // Tanpa penjagaan ini, cicilan lain yang sudah melampaui batas menghasilkan
  // angka negatif, lalu tampil sebagai harga rumah minus di antarmuka.
  return Math.max(0, Math.round(ceiling - existingInstallment));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Interpolasi linear: nilai penuh di `best`, nol di `worst`. */
function gradeBetween(value, best, worst) {
  if (best === worst) return value <= best ? 1 : 0;
  const ratio = (worst - value) / (worst - best);
  return clamp(ratio, 0, 1);
}

function scoreDsr(dsrPercent, dsrLimitPercent) {
  const comfort = dsrLimitPercent * DSR_COMFORT_RATIO;
  return WEIGHTS.dsr * gradeBetween(dsrPercent, comfort, dsrLimitPercent);
}

function scoreEmployment(employmentStatus) {
  const factor = EMPLOYMENT_FACTOR[employmentStatus] ?? 0;
  return WEIGHTS.employment * factor;
}

function scoreDownPayment(dpPercentage) {
  return WEIGHTS.dp * gradeBetween(dpPercentage, DP_FULL_PERCENT, DP_MIN_PERCENT);
}

function scoreTenure(employmentDurationMonths) {
  const months = Math.max(0, employmentDurationMonths ?? 0);
  return WEIGHTS.tenure * clamp(months / TENURE_FULL_MONTHS, 0, 1);
}

function scoreAge(ageYears) {
  if (ageYears >= AGE_PRIME_MIN && ageYears <= AGE_PRIME_MAX) return WEIGHTS.age;
  const distance =
    ageYears < AGE_PRIME_MIN ? AGE_PRIME_MIN - ageYears : ageYears - AGE_PRIME_MAX;
  return WEIGHTS.age * clamp(1 - distance / AGE_FALLOFF_YEARS, 0, 1);
}

function tierFor(score) {
  if (score >= 80) return RISK_TIER.LOW;
  if (score >= 60) return RISK_TIER.MEDIUM;
  return RISK_TIER.HIGH;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * @param {object} input
 * @param {number} input.monthlyInstallment  cicilan pengajuan ini
 * @param {number} input.existingInstallment cicilan lain yang sedang berjalan
 * @param {number} input.monthlyIncome
 * @param {number} input.dpPercentage
 * @param {string} input.employmentStatus
 * @param {number} input.employmentDurationMonths
 * @param {number} input.ageYears
 * @param {number} input.dsrLimitPercent      satu angka, dipakai bersama cek kemampuan
 * @param {string} input.ruleVersion          disimpan bersama skornya
 */
function scoreApplication(input) {
  const {
    monthlyInstallment,
    existingInstallment = 0,
    monthlyIncome,
    dpPercentage,
    employmentStatus,
    employmentDurationMonths,
    ageYears,
    dsrLimitPercent,
    ruleVersion,
  } = input;

  const dsrPercent = debtServiceRatio({
    monthlyInstallment,
    existingInstallment,
    monthlyIncome,
  });

  const breakdown = {
    dsr: round2(scoreDsr(dsrPercent, dsrLimitPercent)),
    employment: round2(scoreEmployment(employmentStatus)),
    dp: round2(scoreDownPayment(dpPercentage)),
    tenure: round2(scoreTenure(employmentDurationMonths)),
    age: round2(scoreAge(ageYears)),
  };

  const total = round2(
    breakdown.dsr + breakdown.employment + breakdown.dp + breakdown.tenure + breakdown.age
  );

  // DSR di atas batas adalah penolakan tersendiri, bukan sekadar kehilangan 35
  // poin. Tanpa penahan ini, pemohon dengan DSR 50% masih bisa mencapai MEDIUM
  // lewat empat komponen lainnya -- padahal cek kemampuan sudah menyatakan dia
  // tidak sanggup.
  const overLimit = dsrPercent > dsrLimitPercent;
  const riskTier = overLimit ? RISK_TIER.HIGH : tierFor(total);

  return {
    score: total,
    riskTier,
    ruleVersion,
    breakdown: {
      ...breakdown,
      dsrRatio: round2(dsrPercent),
      dsrLimitPercent,
      overDsrLimit: overLimit,
      weights: WEIGHTS,
    },
  };
}

module.exports = {
  WEIGHTS,
  debtServiceRatio,
  maxInstallmentWithinDsr,
  scoreApplication,
  tierFor,
};
