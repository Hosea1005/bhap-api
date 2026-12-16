import {
  WEIGHTS,
  DP_FULL_PERCENT,
  TENURE_FULL_MONTHS,
  AGE_PRIME_MIN,
  AGE_PRIME_MAX,
  maxInstallmentWithinDsr,
  scoreApplication,
} from './creditScoring.js';

/**
 * Ulasan awal pengajuan untuk nasabah, sebelum petugas memeriksa dokumen.
 *
 * Dihitung dari data form dengan aturan yang SAMA dengan credit scoring
 * (scoreApplication), jadi perkiraan tier di sini sama dengan skor resmi
 * selama data form tidak berubah. Skor resmi tetap dihitung terpisah setelah
 * semua dokumen wajib terverifikasi (recordCreditScore) dan disimpan; ulasan
 * ini tidak disimpan dan tidak memengaruhi keputusan.
 *
 * Fungsi murni: tidak menyentuh database, env, atau jam.
 *
 * Tingkat per faktor:
 *   GOOD  poin penuh
 *   FAIR  sebagian poin (DSR: di atas 70% batas tapi masih di bawah batas)
 *   POOR  poin kurang dari separuh, atau DSR melewati batas
 */

const LEVEL = Object.freeze({ GOOD: 'GOOD', FAIR: 'FAIR', POOR: 'POOR' });

const DISCLAIMER =
  'Perkiraan dari data form yang kamu isi, belum diverifikasi petugas. Hasil akhir ditentukan setelah dokumen diperiksa.';

const EMPLOYMENT_LABEL = Object.freeze({
  KARYAWAN_TETAP: 'Karyawan tetap',
  PNS_BUMN: 'PNS/BUMN',
  PROFESIONAL: 'Profesional',
  WIRASWASTA: 'Wiraswasta',
  KARYAWAN_KONTRAK: 'Karyawan kontrak',
});

const SUMMARY = Object.freeze({
  LOW: 'Profil pengajuanmu terlihat kuat. Lengkapi dokumen supaya petugas bisa segera memeriksa.',
  MEDIUM: 'Profil pengajuanmu cukup baik. Ada beberapa hal yang bisa memperkuat pengajuan.',
  HIGH: 'Pengajuanmu tetap diproses, tapi ada faktor yang perlu perhatian petugas.',
});

const rupiah = (value) => `Rp${Math.round(value).toLocaleString('id-ID')}`;

function levelFor(points, max) {
  if (points >= max) return LEVEL.GOOD;
  if (points * 2 >= max) return LEVEL.FAIR;
  return LEVEL.POOR;
}

/**
 * @param {object} input
 * @param {number} input.monthlyInstallment
 * @param {number} input.existingInstallment
 * @param {number} input.monthlyIncome
 * @param {number} input.dpPercentage
 * @param {string} input.employmentStatus
 * @param {number} input.employmentDurationMonths
 * @param {number} input.ageYears
 * @param {number} input.dsrLimitPercent
 * @param {string} input.ruleVersion
 * @param {boolean} [input.includeScore]  true untuk STAFF/ADMIN: angka skor dan poin ikut
 */
function buildPreliminaryReview(input) {
  const { includeScore = false, ...scoringInput } = input;
  const result = scoreApplication(scoringInput);
  const { breakdown } = result;
  const limit = scoringInput.dsrLimitPercent;
  const monthlyInstallment = Number(scoringInput.monthlyInstallment);
  const existingInstallment = Number(scoringInput.existingInstallment ?? 0);
  const maxInstallment = maxInstallmentWithinDsr({
    monthlyIncome: Number(scoringInput.monthlyIncome),
    existingInstallment,
    dsrLimitPercent: limit,
  });

  const factors = [];
  const suggestions = [];

  // DSR
  const dsrLevel = breakdown.overDsrLimit
    ? LEVEL.POOR
    : breakdown.dsr >= WEIGHTS.dsr
      ? LEVEL.GOOD
      : LEVEL.FAIR;
  factors.push({
    factor: 'DSR',
    level: dsrLevel,
    message:
      dsrLevel === LEVEL.POOR
        ? `Total cicilan ${breakdown.dsrRatio}% dari penghasilan, melewati batas ${limit}%.`
        : dsrLevel === LEVEL.FAIR
          ? `Total cicilan ${breakdown.dsrRatio}% dari penghasilan, mendekati batas ${limit}%.`
          : `Total cicilan ${breakdown.dsrRatio}% dari penghasilan, aman di bawah batas ${limit}%.`,
  });
  if (dsrLevel === LEVEL.POOR) {
    suggestions.push(
      maxInstallment > 0
        ? `Supaya DSR di bawah ${limit}%, cicilan KPR maksimal ${rupiah(maxInstallment)}/bulan ` +
            `(sekarang ${rupiah(monthlyInstallment)}). Perbesar DP, perpanjang tenor, atau pilih properti yang lebih terjangkau.`
        : `Cicilan lain yang berjalan sudah mencapai batas DSR ${limit}%. Lunasi sebagian cicilan lain dulu untuk memperkuat pengajuan.`
    );
  }

  // Pekerjaan
  const employmentLevel = levelFor(breakdown.employment, WEIGHTS.employment);
  const employmentLabel = EMPLOYMENT_LABEL[scoringInput.employmentStatus] ?? scoringInput.employmentStatus;
  factors.push({
    factor: 'EMPLOYMENT',
    level: employmentLevel,
    message:
      employmentLevel === LEVEL.GOOD
        ? `${employmentLabel}: penghasilan dinilai paling stabil.`
        : employmentLevel === LEVEL.FAIR
          ? `${employmentLabel}: penghasilan dinilai cukup stabil.`
          : `${employmentLabel}: penghasilan dinilai kurang stabil.`,
  });

  // DP
  const dpLevel = levelFor(breakdown.dp, WEIGHTS.dp);
  const dp = Number(scoringInput.dpPercentage);
  factors.push({
    factor: 'DOWN_PAYMENT',
    level: dpLevel,
    message:
      dpLevel === LEVEL.GOOD
        ? `DP ${dp}% sudah ideal.`
        : `DP ${dp}%. DP ${DP_FULL_PERCENT}% atau lebih memperkuat pengajuan.`,
  });
  if (dpLevel === LEVEL.POOR) {
    suggestions.push(`Pertimbangkan menaikkan DP mendekati ${DP_FULL_PERCENT}% untuk memperkuat pengajuan.`);
  }

  // Masa kerja
  const tenureLevel = levelFor(breakdown.tenure, WEIGHTS.tenure);
  const months = Number(scoringInput.employmentDurationMonths ?? 0);
  factors.push({
    factor: 'EMPLOYMENT_DURATION',
    level: tenureLevel,
    message:
      tenureLevel === LEVEL.GOOD
        ? `Masa kerja ${months} bulan sudah memenuhi.`
        : `Masa kerja ${months} bulan; nilai penuh mulai ${TENURE_FULL_MONTHS} bulan.`,
  });

  // Usia
  const ageLevel = levelFor(breakdown.age, WEIGHTS.age);
  factors.push({
    factor: 'AGE',
    level: ageLevel,
    message:
      ageLevel === LEVEL.GOOD
        ? `Usia ${scoringInput.ageYears} tahun berada di rentang ideal.`
        : `Usia ${scoringInput.ageYears} tahun di luar rentang ideal ${AGE_PRIME_MIN}–${AGE_PRIME_MAX} tahun.`,
  });

  const review = {
    estimatedRiskTier: result.riskTier,
    summary: SUMMARY[result.riskTier],
    dsr: {
      ratio: breakdown.dsrRatio,
      limit,
      withinLimit: !breakdown.overDsrLimit,
      monthlyInstallment,
      existingInstallment,
      maxMonthlyInstallment: maxInstallment,
    },
    factors,
    suggestions,
    ruleVersion: result.ruleVersion,
    disclaimer: DISCLAIMER,
  };
  if (includeScore) {
    review.estimatedScore = result.score;
    review.breakdown = breakdown;
  }
  return review;
}

export { buildPreliminaryReview, LEVEL as REVIEW_LEVEL };
