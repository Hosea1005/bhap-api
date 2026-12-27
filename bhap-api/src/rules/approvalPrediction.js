import { APPLICATION_STATUS, APPROVED_STATUSES, DECIDED_STATUSES, RISK_TIER } from '../constants.js';

/**
 * Prediksi peluang pengajuan disetujui, untuk ditampilkan ke nasabah setelah
 * form dikirim. Fungsi murni.
 *
 * Dasarnya dua hal, keduanya dari parameter penilaian yang sudah ada:
 *
 *   1. Tier risiko dari aturan skor (creditScoring.js) -- skor resmi bila
 *      sudah ada, selain itu perkiraan dari data form (preliminaryReview).
 *        LOW    -> LIKELY_APPROVED      peluang besar disetujui
 *        MEDIUM -> NEEDS_CONSIDERATION  bergantung pada pertimbangan petugas
 *        HIGH   -> UNLIKELY_APPROVED    peluang kecil (termasuk DSR di atas batas)
 *
 *   2. Riwayat: berapa persen pengajuan dengan tier yang sama yang disetujui
 *      petugas. Hanya ditampilkan bila sampelnya cukup (MIN_HISTORY_SAMPLE),
 *      supaya dua-tiga keputusan tidak tampil sebagai "peluang 100%".
 *
 * Prediksi TIDAK pernah mengubah status atau skor dan bukan keputusan:
 * keputusan tetap milik STAFF (L1). Pengajuan yang sudah diputuskan
 * mengembalikan hasil sebenarnya, bukan prediksi.
 */

const MIN_HISTORY_SAMPLE = 10;

const OUTCOME = Object.freeze({
  LIKELY_APPROVED: 'LIKELY_APPROVED',
  NEEDS_CONSIDERATION: 'NEEDS_CONSIDERATION',
  UNLIKELY_APPROVED: 'UNLIKELY_APPROVED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
});

const LABEL = Object.freeze({
  LIKELY_APPROVED: 'Berpeluang besar disetujui',
  NEEDS_CONSIDERATION: 'Perlu pertimbangan petugas',
  UNLIKELY_APPROVED: 'Berpeluang kecil disetujui',
  APPROVED: 'Pengajuan disetujui',
  REJECTED: 'Pengajuan ditolak',
});

const OUTCOME_BY_TIER = Object.freeze({
  [RISK_TIER.LOW]: OUTCOME.LIKELY_APPROVED,
  [RISK_TIER.MEDIUM]: OUTCOME.NEEDS_CONSIDERATION,
  [RISK_TIER.HIGH]: OUTCOME.UNLIKELY_APPROVED,
});

// Tier dari dasar yang dipakai (bisa skor resmi), jadi tidak memakai review.summary
// yang selalu menggambarkan perkiraan form.
const TIER_SUMMARY = Object.freeze({
  [RISK_TIER.LOW]: 'Profil pengajuanmu terlihat kuat.',
  [RISK_TIER.MEDIUM]: 'Profil pengajuanmu cukup baik, dengan beberapa hal yang bisa diperkuat.',
  [RISK_TIER.HIGH]: 'Ada faktor yang perlu perhatian petugas.',
});

const BASIS_NOTE = Object.freeze({
  FORM_DATA: 'Penilaian ini dari data form yang kamu isi dan belum diverifikasi.',
  OFFICIAL_SCORE: 'Penilaian ini dari skor resmi setelah dokumen terverifikasi.',
});

const DISCLAIMER =
  'Prediksi ini dihitung dari parameter penilaian dan riwayat keputusan, bukan keputusan resmi. ' +
  'Keputusan akhir ditentukan petugas setelah dokumen diperiksa.';

const DECIDED_DISCLAIMER =
  'Ini hasil keputusan petugas. Penjelasan faktor di atas dihitung dari parameter penilaian untuk membantu memahami hasilnya.';

const STATUS_NOTES = Object.freeze({
  [APPLICATION_STATUS.SUBMITTED]: 'Pengajuan sudah diterima. Unggah dokumen wajib supaya bisa segera diperiksa.',
  [APPLICATION_STATUS.DOCUMENT_VERIFICATION]: 'Dokumen sedang diperiksa petugas.',
  [APPLICATION_STATUS.DOCUMENT_REVISION]: 'Ada dokumen yang perlu diperbaiki. Kirim perbaikan sebelum batas waktu.',
  [APPLICATION_STATUS.CREDIT_SCORING]: 'Skor kredit sedang dihitung.',
  [APPLICATION_STATUS.UNDER_REVIEW]: 'Dokumen lengkap. Pengajuan sedang ditinjau petugas.',
  // Sama dengan UNDER_REVIEW: bolak-balik analis <-> pemutus tidak diperlihatkan.
  [APPLICATION_STATUS.PENDING_APPROVAL]: 'Dokumen lengkap. Pengajuan sedang ditinjau petugas.',
  [APPLICATION_STATUS.APPROVED]: 'Cabang akan mengabarimu jadwal akad kredit.',
  [APPLICATION_STATUS.AKAD_SCHEDULED]: 'Akad kredit sudah dijadwalkan. Lihat jadwal dan SPK di detail pengajuan.',
  [APPLICATION_STATUS.COMPLETED]: 'Akad kredit sudah selesai.',
});

/**
 * @param {{ approved: number, rejected: number } | null | undefined} stats  keputusan untuk satu tier
 */
function historyOf(tier, stats) {
  const approved = Number(stats?.approved ?? 0);
  const rejected = Number(stats?.rejected ?? 0);
  const sampleSize = approved + rejected;
  return {
    riskTier: tier,
    sampleSize,
    approvalRatePercent:
      sampleSize >= MIN_HISTORY_SAMPLE ? Math.round((approved / sampleSize) * 1000) / 10 : null,
    minSampleSize: MIN_HISTORY_SAMPLE,
  };
}

const unique = (items) => [...new Set(items.filter(Boolean))];

/**
 * @param {object} input
 * @param {string} input.status                 status pengajuan saat ini
 * @param {object} input.review                 hasil buildPreliminaryReview
 * @param {{ riskTier: string } | null} input.officialScore  skor resmi terakhir, bila ada
 * @param {{ approved: number, rejected: number } | null} input.tierStats  riwayat keputusan untuk tier itu
 * @param {string[]} [input.improvementTips]    saran tambahan (rejectionSuggestions), dipakai bila peluangnya tidak besar
 */
function predictApproval({ status, review, officialScore = null, tierStats = null, improvementTips = [] }) {
  const riskTier = officialScore?.riskTier ?? review.estimatedRiskTier;
  const basis = officialScore ? 'OFFICIAL_SCORE' : 'FORM_DATA';
  // "Sudah diputus": ketiga status disetujui ditambah REJECTED. PENDING_APPROVAL
  // belum diputus (nasabah melihatnya sebagai UNDER_REVIEW).
  const decided = DECIDED_STATUSES.includes(status);
  const outcome = decided
    ? (APPROVED_STATUSES.includes(status) ? OUTCOME.APPROVED : OUTCOME.REJECTED)
    : OUTCOME_BY_TIER[riskTier] ?? OUTCOME.NEEDS_CONSIDERATION;

  const strengths = review.factors.filter((f) => f.level === 'GOOD').map((f) => f.message);
  const concerns = review.factors.filter((f) => f.level !== 'GOOD').map((f) => f.message);
  const history = historyOf(riskTier, tierStats);

  // Saran DP/harga rumah (rejectionSuggestions) hanya relevan bila DSR melewati
  // batas, dan berguna juga untuk pengajuan yang ditolak (untuk mengajukan ulang).
  const tips =
    outcome === OUTCOME.LIKELY_APPROVED || outcome === OUTCOME.APPROVED
      ? review.suggestions
      : unique([...review.suggestions, ...(review.dsr.withinLimit ? [] : improvementTips)]);

  const sentences = [];
  if (decided) {
    sentences.push(`${LABEL[outcome]}.`);
  } else {
    sentences.push(`${LABEL[outcome]}. ${TIER_SUMMARY[riskTier] ?? ''} ${BASIS_NOTE[basis]}`.replace(/\s+/g, ' '));
    if (history.approvalRatePercent !== null) {
      sentences.push(
        `Dari ${history.sampleSize} pengajuan dengan profil risiko serupa yang sudah diputuskan, ` +
          `${String(history.approvalRatePercent).replace('.', ',')}% disetujui.`
      );
    }
  }
  if (STATUS_NOTES[status]) sentences.push(STATUS_NOTES[status]);

  return {
    outcome,
    label: LABEL[outcome],
    decided,
    basis,
    estimatedRiskTier: riskTier,
    history,
    summary: sentences.join(' '),
    strengths,
    concerns,
    improvementTips: tips,
    disclaimer: decided ? DECIDED_DISCLAIMER : DISCLAIMER,
  };
}

export { predictApproval, OUTCOME as PREDICTION_OUTCOME, MIN_HISTORY_SAMPLE };
