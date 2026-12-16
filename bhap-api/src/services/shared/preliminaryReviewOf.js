import { buildPreliminaryReview } from '../../rules/preliminaryReview.js';
import Application from '../../models/Application.js';
import logger from '../../utils/logger.js';

/**
 * Ulasan awal (rules/preliminaryReview.js) dari data form sebuah pengajuan.
 * Dipakai I1, I3, dan prediksi pengajuan supaya ketiganya selalu sama.
 *
 * Usia dihitung pada tanggal pengajuan dikirim (atau `at` bila belum ada),
 * sama seperti saat form diisi. Data lama yang tidak lengkap menghasilkan
 * null, bukan error: pengajuan dan detailnya tidak boleh gagal dibuka.
 *
 * @param {object} application  baris pengajuan (atau input form + monthlyInstallment)
 * @param {{ params: {dsrLimitPercent: number}, ruleVersion: string, includeScore?: boolean,
 *           ageYears?: number, at?: Date }} options
 */
function preliminaryReviewOf(application, { params, ruleVersion, includeScore = false, ageYears, at = new Date() }) {
  try {
    const reference = application.submittedAt ? new Date(application.submittedAt) : at;
    return buildPreliminaryReview({
      monthlyInstallment: Number(application.monthlyInstallment),
      existingInstallment: Number(application.existingInstallment ?? 0),
      monthlyIncome: Number(application.monthlyIncome),
      dpPercentage: Number(application.dpPercentage),
      employmentStatus: application.employmentStatus,
      employmentDurationMonths: Number(application.employmentDurationMonths),
      ageYears: ageYears ?? Application.ageYears(application.birthDate, reference),
      dsrLimitPercent: Number(params.dsrLimitPercent),
      ruleVersion,
      includeScore,
    });
  } catch (error) {
    logger.warn({ err: error }, 'preliminary_review_failed');
    return null;
  }
}

export { preliminaryReviewOf };
