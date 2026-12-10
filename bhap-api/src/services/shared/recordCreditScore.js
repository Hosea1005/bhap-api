import { scoreApplication } from '../../rules/creditScoring.js';
import Application from '../../models/Application.js';
import { InvalidStateTransitionError } from '../../errors/index.js';
import { APPLICATION_STATUS, ACTOR_ROLE } from '../../constants.js';

/**
 * Menghitung dan menyimpan skor di dalam transaksi pemanggil, lalu memajukan
 * pengajuan dari CREDIT_SCORING ke UNDER_REVIEW.
 *
 * Dipakai dua jalur: otomatis (SYSTEM) saat dokumen terakhir diverifikasi,
 * dan K1 oleh STAFF. Pemanggil memastikan dokumennya lengkap dan statusnya
 * boleh diskor.
 */
async function recordCreditScore(
  { application, actorId = null, actorRole = ACTOR_ROLE.SYSTEM, tx },
  { applications, scores, statusHistory, dsrLimitPercent, ruleVersion }
) {
  const { applicationsId } = application;

  const result = scoreApplication({
    monthlyInstallment: Number(application.monthlyInstallment),
    existingInstallment: Number(application.existingInstallment ?? 0),
    monthlyIncome: Number(application.monthlyIncome),
    dpPercentage: Number(application.dpPercentage),
    employmentStatus: application.employmentStatus,
    employmentDurationMonths: Number(application.employmentDurationMonths),
    ageYears: Application.ageYears(application.birthDate),
    dsrLimitPercent,
    ruleVersion,
  });

  // Perhitungan ulang menambah baris baru, tidak menimpa: riwayat skor
  // adalah jejak audit, dan rule_version ikut disimpan.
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
    const moved = await applications.transitionStatus(applicationsId, application.status, to, false, tx);
    // Status sudah diubah request lain: seluruh transaksi dibatalkan,
    // termasuk baris skor yang baru ditulis.
    if (moved === 0) throw new InvalidStateTransitionError(application.status, to);

    await statusHistory.create(
      {
        applicationsId,
        fromStatus: application.status,
        toStatus: to,
        changedBy: actorId,
        actorRole,
        notes: `Skor ${result.score} (${result.riskTier})`,
      },
      tx
    );
  }

  return score;
}

export { recordCreditScore };
