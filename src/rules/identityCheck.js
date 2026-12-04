/**
 * Membandingkan data NIK dari Dukcapil (lewat vendor e-KYC, lihat
 * IdentityVerificationService) dengan data yang sudah diisi nasabah sendiri
 * saat mengajukan KPR.
 *
 * Fungsi murni: tidak memanggil vendor, tidak menyentuh database. Yang
 * memanggil vendor ada di integrations/; yang memutuskan apakah hasilnya
 * cocok ada di sini.
 *
 * Arahnya KEBALIKAN dari documentMatch.js: di sana KTP hasil OCR dibandingkan
 * ke data pengajuan (keduanya "klaim", belum tentu benar). Di sini, data
 * Dukcapil dianggap AUTORITATIF (sumber kebenaran negara untuk identitas) dan
 * dibandingkan TERHADAP klaim nasabah -- kalau beda, yang dicurigai salah
 * adalah data pengajuan/KTP yang diunggah, bukan Dukcapil.
 *
 * Hasilnya adalah SARAN untuk staf, bukan keputusan. Fungsi ini tidak menulis
 * apa pun ke database.
 */

const SEVERITY_RANK = Object.freeze({ info: 0, low: 1, medium: 2, high: 3 });

function normalizeText(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function finding(field, severity, message) {
  return { field, severity, message };
}

/**
 * @param {object} input
 * @param {{ found: boolean, name: string|null, birthDate: string|null }} input.dukcapil
 * @param {{ birthDate: string }} input.application
 * @param {{ name: string }} input.applicant
 * @returns {{
 *   findings: Array<{ field: string, severity: 'info'|'low'|'medium'|'high', message: string }>,
 *   suggestion: 'MATCH'|'REVIEW_NEEDED'
 * }}
 */
function evaluateIdentity({ dukcapil, application, applicant }) {
  const findings = [];

  if (!dukcapil?.found) {
    // NIK tidak ditemukan di Dukcapil sama sekali -- ini jauh lebih serius
    // daripada sekadar field yang beda, karena berarti NIK yang diajukan
    // mungkin tidak valid/tidak terdaftar.
    findings.push(
      finding(
        'nik',
        'high',
        'NIK tidak ditemukan di data Dukcapil -- periksa ulang nomor yang diajukan, ' +
          'kemungkinan salah ketik atau NIK tidak valid.'
      )
    );
    return { findings, suggestion: 'REVIEW_NEEDED' };
  }

  findings.push(finding('nik', 'info', 'NIK ditemukan dan terverifikasi di data Dukcapil.'));

  if (dukcapil.name) {
    const same = normalizeText(dukcapil.name) === normalizeText(applicant?.name);
    findings.push(
      same
        ? finding('name', 'info', 'Nama di Dukcapil cocok dengan nama akun nasabah.')
        : finding(
            'name',
            'high',
            `Nama di Dukcapil ("${dukcapil.name}") berbeda dari nama akun nasabah ("${applicant?.name}").`
          )
    );
  } else {
    findings.push(finding('name', 'low', 'Vendor tidak mengembalikan nama pembanding.'));
  }

  if (dukcapil.birthDate) {
    const same = String(dukcapil.birthDate) === String(application?.birthDate);
    findings.push(
      same
        ? finding('birthDate', 'info', 'Tanggal lahir di Dukcapil cocok dengan data pengajuan.')
        : finding(
            'birthDate',
            'high',
            `Tanggal lahir di Dukcapil (${dukcapil.birthDate}) berbeda dari data pengajuan ` +
              `(${application?.birthDate}).`
          )
    );
  } else {
    findings.push(finding('birthDate', 'low', 'Vendor tidak mengembalikan tanggal lahir pembanding.'));
  }

  const worst = findings.reduce((acc, f) => Math.max(acc, SEVERITY_RANK[f.severity] ?? 0), 0);

  return {
    findings,
    suggestion: worst >= SEVERITY_RANK.medium ? 'REVIEW_NEEDED' : 'MATCH',
  };
}

export { evaluateIdentity };
