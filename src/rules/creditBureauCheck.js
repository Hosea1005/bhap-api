/**
 * Menafsirkan hasil cek biro kredit (lihat CreditBureauService) jadi
 * temuan yang bisa dibaca staf.
 *
 * Fungsi murni: tidak memanggil provider, tidak menyentuh database, dan sama
 * sekali TIDAK mengubah angka skor kredit atau risk tier yang sudah dihitung
 * deterministik oleh rules/creditScoring.js -- ini pemeriksaan
 * terpisah dan tambahan, bukan bagian dari RunCreditScoring.
 *
 * Skala kolektibilitas 1-5 mengikuti standar OJK/SLIK:
 *   1 Lancar, 2 Dalam Perhatian Khusus (DPK), 3 Kurang Lancar,
 *   4 Diragukan, 5 Macet.
 * Kolektibilitas >= 3 dianggap tunggakan bermasalah (non-performing).
 */

const COLLECTIBILITY_LABEL = Object.freeze({
  1: 'Lancar',
  2: 'Dalam Perhatian Khusus (DPK)',
  3: 'Kurang Lancar',
  4: 'Diragukan',
  5: 'Macet',
});

const PROBLEMATIC_COLLECTIBILITY_THRESHOLD = 3;

function finding(field, severity, message) {
  return { field, severity, message };
}

/**
 * @param {{
 *   hasActiveBadDebt: boolean,
 *   worstCollectibility: number|null,
 *   activeFacilitiesCount: number,
 *   asOfDate: string|null
 * }} report
 * @returns {{
 *   findings: Array<{ field: string, severity: 'info'|'low'|'medium'|'high', message: string }>,
 *   suggestion: 'MATCH'|'REVIEW_NEEDED'
 * }}
 */
function evaluateCreditBureau(report) {
  const findings = [];
  const worst = report?.worstCollectibility ?? null;

  if (worst == null) {
    findings.push(
      finding('creditHistory', 'info', 'Tidak ditemukan fasilitas kredit aktif atas nama nasabah ini.')
    );
  } else {
    const label = COLLECTIBILITY_LABEL[worst] ?? `kode ${worst}`;
    if (worst >= PROBLEMATIC_COLLECTIBILITY_THRESHOLD) {
      findings.push(
        finding(
          'collectibility',
          'high',
          `Kolektibilitas terburuk yang tercatat: ${worst} (${label}) -- ada riwayat tunggakan ` +
            'bermasalah pada fasilitas kredit lain.'
        )
      );
    } else {
      findings.push(
        finding(
          'collectibility',
          'info',
          `Kolektibilitas terburuk yang tercatat: ${worst} (${label}) -- tergolong lancar.`
        )
      );
    }
  }

  if (report?.hasActiveBadDebt) {
    findings.push(
      finding(
        'activeBadDebt',
        'high',
        'Tercatat memiliki tunggakan aktif yang belum lunas pada fasilitas kredit lain.'
      )
    );
  }

  if (Number(report?.activeFacilitiesCount) > 0) {
    findings.push(
      finding(
        'activeFacilities',
        'info',
        `Memiliki ${report.activeFacilitiesCount} fasilitas kredit aktif lainnya -- dipertimbangkan ` +
          'manual bersama DSR yang sudah dihitung di skor kredit.'
      )
    );
  }

  const worstSeverity = findings.some((f) => f.severity === 'high');

  return {
    findings,
    suggestion: worstSeverity ? 'REVIEW_NEEDED' : 'MATCH',
  };
}

export { evaluateCreditBureau, COLLECTIBILITY_LABEL, PROBLEMATIC_COLLECTIBILITY_THRESHOLD };
