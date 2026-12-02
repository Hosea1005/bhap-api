'use strict';

const { scoreApplication } = require('../../domain/services/creditScoring');
const Application = require('../../domain/entities/Application');
const { InvalidStateTransitionError } = require('../../domain/errors');
const { APPLICATION_STATUS } = require('../../domain/constants');

/**
 * Menghitung dan menyimpan skor di dalam transaksi pemanggil, lalu memajukan
 * pengajuan dari CREDIT_SCORING ke UNDER_REVIEW.
 *
 * Dipakai dua jalur: otomatis saat dokumen terakhir diverifikasi, dan hitung
 * ulang manual oleh STAFF. Pemanggil bertanggung jawab memastikan dokumennya
 * lengkap dan statusnya boleh diskor.
 */
async function recordCreditScore(
  { application, actorId, tx },
  { applications, scores, statusHistory, dsrLimitPercent, ruleVersion }
) {
  const { applicationsId } = application;

  const result = scoreApplication({
    monthlyInstallment: application.monthlyInstallment,
    existingInstallment: application.existingInstallment,
    monthlyIncome: application.monthlyIncome,
    dpPercentage: application.dpPercentage,
    employmentStatus: application.employmentStatus,
    employmentDurationMonths: application.employmentDurationMonths,
    ageYears: Application.ageYears(application.birthDate),
    dsrLimitPercent,
    ruleVersion,
  });

  // Perhitungan ulang menambah baris baru, tidak menimpa. Riwayat skor adalah
  // bagian dari jejak audit: pertanyaan "kenapa pengajuan ini dapat 76" harus
  // tetap bisa dijawab setelah bobot aturan diubah, dan itulah guna
  // rule_version yang ikut disimpan.
  const score = await scores.create(
    {
      applicationsId,
      score: result.score,
      riskTier: result.riskTier,
      breakdown: result.breakdown,
      ruleVersion: result.ruleVersion,
    },
    tx
  );

  if (application.status === APPLICATION_STATUS.CREDIT_SCORING) {
    const to = APPLICATION_STATUS.UNDER_REVIEW;
    const moved = await applications.transitionStatus(
      applicationsId,
      application.status,
      to,
      false,
      tx
    );
    // Status sudah diubah request lain. Seluruh transaksi dibatalkan, termasuk
    // baris skor yang baru ditulis.
    if (moved === 0) throw new InvalidStateTransitionError(application.status, to);

    await statusHistory.create(
      {
        applicationsId,
        fromStatus: application.status,
        toStatus: to,
        changedBy: actorId,
        notes: `Skor ${result.score} (${result.riskTier})`,
      },
      tx
    );
  }

  return score;
}

module.exports = { recordCreditScore };
