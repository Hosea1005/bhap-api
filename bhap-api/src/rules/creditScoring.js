import { RISK_TIER, EMPLOYMENT_STATUS } from '../constants.js';

/**
 * Credit scoring berbasis aturan, ruleVersion v1.0 (handoff §7.4). Fungsi
 * murni: tidak menyentuh database, tidak membaca env, tidak memakai jam. Dua
 * pemanggilan dengan masukan yang sama selalu menghasilkan skor yang sama.
 *
 * Komponen (bulat, total maks 100):
 *
 *   DSR        35  dsr <= 0,7 x limit -> 35; dsr >= limit -> 0;
 *                  di antaranya round(35 x (limit - dsr) / (0,3 x limit))
 *   Pekerjaan  20  TETAP 20, PNS_BUMN 20, PROFESIONAL 16, WIRASWASTA 12, KONTRAK 8
 *   DP         20  >= 30% -> 20; < 10% -> 0; di antaranya round(20 x (dp - 10) / 20)
 *   Masa kerja 15  round(min(bulan / 36, 1) x 15)
 *   Umur       10  25-45 tahun -> 10; selain itu 5
 *
 * Tier: DSR di atas batas -> selalu HIGH (overDsrLimit). Selain itu skor >= 80
 * LOW, >= 60 MEDIUM, < 60 HIGH.
 *
 * Ambang DSR diturunkan dari satu dsrLimitPercent yang juga dipakai cek
 * kemampuan (H2). Kalau keduanya berbeda, nasabah akan melihat "kamu mampu"
 * lalu ditahan di HIGH oleh skor.
 */

const WEIGHTS = Object.freeze({
  dsr: 35,
  employment: 20,
  dp: 20,
  tenure: 15,
  age: 10,
});

const DSR_COMFORT_RATIO = 0.7;

const EMPLOYMENT_POINTS = Object.freeze({
  [EMPLOYMENT_STATUS.KARYAWAN_TETAP]: 20,
  [EMPLOYMENT_STATUS.PNS_BUMN]: 20,
  [EMPLOYMENT_STATUS.PROFESIONAL]: 16,
  [EMPLOYMENT_STATUS.WIRASWASTA]: 12,
  [EMPLOYMENT_STATUS.KARYAWAN_KONTRAK]: 8,
});

const DP_FULL_PERCENT = 30;
const DP_MIN_PERCENT = 10;
const TENURE_FULL_MONTHS = 36;
const AGE_PRIME_MIN = 25;
const AGE_PRIME_MAX = 45;

/** Dibulatkan satu desimal, seperti round1 di shared/finance.ts. */
function round1(value) {
  return Math.round(value * 10) / 10;
}

/** DSR dalam persen, satu desimal (§7.2). */
function debtServiceRatio({ monthlyInstallment, existingInstallment = 0, monthlyIncome }) {
  if (!(monthlyIncome > 0)) {
    throw new TypeError('monthlyIncome harus lebih besar dari nol.');
  }
  return round1(((monthlyInstallment + existingInstallment) / monthlyIncome) * 100);
}

/** Cicilan maksimum yang masih di dalam batas DSR (§7.3 langkah 1-2). Nol bila terlampaui. */
function maxInstallmentWithinDsr({ monthlyIncome, existingInstallment = 0, dsrLimitPercent }) {
  const ceiling = (monthlyIncome * dsrLimitPercent) / 100;
  // Tanpa penjagaan ini, cicilan lain yang sudah melampaui batas menghasilkan
  // angka negatif, lalu tampil sebagai harga rumah minus di antarmuka.
  return Math.max(0, Math.floor(ceiling - existingInstallment));
}

function scoreDsr(dsrPercent, limit) {
  if (dsrPercent <= DSR_COMFORT_RATIO * limit) return WEIGHTS.dsr;
  if (dsrPercent >= limit) return 0;
  return Math.round((WEIGHTS.dsr * (limit - dsrPercent)) / ((1 - DSR_COMFORT_RATIO) * limit));
}

function scoreEmployment(employmentStatus) {
  return EMPLOYMENT_POINTS[employmentStatus] ?? 0;
}

function scoreDownPayment(dp) {
  if (dp >= DP_FULL_PERCENT) return WEIGHTS.dp;
  if (dp < DP_MIN_PERCENT) return 0;
  return Math.round((WEIGHTS.dp * (dp - DP_MIN_PERCENT)) / (DP_FULL_PERCENT - DP_MIN_PERCENT));
}

function scoreTenure(months) {
  const value = Math.max(0, months ?? 0);
  return Math.round(Math.min(value / TENURE_FULL_MONTHS, 1) * WEIGHTS.tenure);
}

function scoreAge(ageYears) {
  return ageYears >= AGE_PRIME_MIN && ageYears <= AGE_PRIME_MAX ? WEIGHTS.age : 5;
}

function tierFor(score) {
  if (score >= 80) return RISK_TIER.LOW;
  if (score >= 60) return RISK_TIER.MEDIUM;
  return RISK_TIER.HIGH;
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

  const dsrRatio = debtServiceRatio({ monthlyInstallment, existingInstallment, monthlyIncome });

  const parts = {
    dsr: scoreDsr(dsrRatio, dsrLimitPercent),
    employment: scoreEmployment(employmentStatus),
    dp: scoreDownPayment(dpPercentage),
    tenure: scoreTenure(employmentDurationMonths),
    age: scoreAge(ageYears),
  };
  const score = parts.dsr + parts.employment + parts.dp + parts.tenure + parts.age;

  // DSR di atas batas adalah penolakan tersendiri, bukan sekadar kehilangan 35
  // poin: empat komponen lain bisa saja mengangkatnya ke MEDIUM.
  const overDsrLimit = dsrRatio > dsrLimitPercent;
  const riskTier = overDsrLimit ? RISK_TIER.HIGH : tierFor(score);

  return {
    score,
    riskTier,
    ruleVersion,
    breakdown: {
      ...parts,
      dsrRatio,
      dsrLimitPercent,
      overDsrLimit,
    },
  };
}

export {
  WEIGHTS,
  DP_FULL_PERCENT,
  TENURE_FULL_MONTHS,
  AGE_PRIME_MIN,
  AGE_PRIME_MAX,
  round1,
  debtServiceRatio,
  maxInstallmentWithinDsr,
  scoreApplication,
  tierFor,
};
