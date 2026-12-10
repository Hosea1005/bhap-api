/**
 * Bentuk keluaran yang dipakai lebih dari satu service. Fungsi murni.
 */

/** Dokumen untuk klien (J1-J4, I3). file_url tidak pernah ikut. */
function documentView(doc) {
  if (!doc) return null;
  return {
    documentsId: doc.documentsId,
    applicationsId: doc.applicationsId,
    docType: doc.docType,
    verificationStatus: doc.verificationStatus,
    mimeType: doc.mimeType ?? null,
    fileSize: doc.fileSize ?? null,
    fileName: doc.fileName ?? null,
    uploadedAt: doc.uploadedAt,
    rejectionReason: doc.rejectionReason ?? null,
    verifiedAt: doc.verifiedAt ?? null,
    verifiedByName: doc.verifiedByName ?? null,
    isLatest: doc.isLatest ?? true,
  };
}

/** Skor lengkap untuk STAFF/ADMIN (K1/K2). */
function scoreView(score) {
  if (!score) return null;
  const breakdown = score.breakdown ?? {};
  return {
    scoresId: score.scoresId,
    score: Number(score.score),
    riskTier: score.riskTier,
    ruleVersion: score.ruleVersion,
    calculatedAt: score.calculatedAt,
    breakdown: {
      dsr: breakdown.dsr,
      dsrRatio: breakdown.dsrRatio,
      employment: breakdown.employment,
      dp: breakdown.dp,
      tenure: breakdown.tenure,
      age: breakdown.age,
      dsrLimitPercent: breakdown.dsrLimitPercent,
      overDsrLimit: breakdown.overDsrLimit,
    },
    dsrLimit: breakdown.dsrLimitPercent,
  };
}

/** Nasabah hanya melihat tier risiko dan DSR-nya (K2). */
function nasabahScoreView(score) {
  if (!score) return null;
  return { riskTier: score.riskTier, breakdown: { dsrRatio: score.breakdown?.dsrRatio ?? null } };
}

/** "3175010101900012" -> "3175 •••• •••• 0012". NIK utuh tidak pernah dikirim. */
function maskNik(nik) {
  if (!nik) return null;
  const digits = String(nik).replace(/\D/g, '');
  if (digits.length < 8) return '•••• •••• •••• ••••';
  return `${digits.slice(0, 4)} •••• •••• ${digits.slice(-4)}`;
}

/** Tanggal hari ini di WIB ditambah n hari, 'YYYY-MM-DD'. */
function wibDatePlusDays(days, now = new Date()) {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  wib.setUTCDate(wib.getUTCDate() + days);
  return wib.toISOString().slice(0, 10);
}

export { documentView, scoreView, nasabahScoreView, maskNik, wibDatePlusDays };
