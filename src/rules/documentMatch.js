import { DOCUMENT_TYPE } from '../constants.js';

/**
 * Mencocokkan field yang diekstrak dari berkas dokumen dengan data yang
 * sudah diisi nasabah sendiri saat mengajukan KPR.
 *
 * Fungsi murni: tidak memanggil AI, tidak menyentuh database, tidak membaca
 * jam. Yang memanggil model ada di integrations/; yang memutuskan apakah
 * hasilnya cocok ada di sini, supaya aturan pencocokan bisa diuji tanpa
 * panggilan jaringan dan tidak diam-diam berubah kalau prompt AI-nya diubah.
 *
 * Hasilnya adalah SARAN untuk staf, bukan keputusan. Satu-satunya jalan
 * mengubah verification_status tetap PATCH .../verify -- fungsi ini tidak
 * menulis apa pun ke database, dan tidak dipanggil oleh VerifyDocument.
 *
 * KTP diekstrak lebih lengkap dari yang dibandingkan di sini (lihat
 * GeminiDocumentExtractionService): gender, alamat, agama, status
 * perkawinan, dst ikut terbaca dan tetap dikirim ke staf lewat
 * `extractedFields`, tapi tidak menghasilkan finding tersendiri karena
 * gry_app_users/gry_applications memang tidak punya kolom pembandingnya
 * (lihat sql/01-ddl.sql). Hanya nik (validasi format), name, dan birthDate
 * yang punya padanan di database untuk benar-benar dicocokkan.
 *
 * `confidence` dari model (lihat evaluateExtraction) ikut menentukan
 * suggestion akhir: kalau model sendiri melaporkan keyakinan rendah, hasilnya
 * dipaksa REVIEW_NEEDED walau semua field yang terbaca "cocok" -- keyakinan
 * rendah pada OCR yang kebetulan cocok tetap tidak boleh dianggap aman.
 */

// Slip gaji jarang persis sama dengan angka yang diklaim nasabah (potongan,
// pembulatan, tunjangan yang kadang dihitung kadang tidak). Toleransi ini
// bukan ck_gry_* mana pun -- murni ambang kenyamanan staf, boleh diubah tanpa
// migrasi database.
const INCOME_TOLERANCE_PERCENT = 15;

const SEVERITY_RANK = Object.freeze({ info: 0, low: 1, medium: 2, high: 3 });

function normalizeText(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** null berarti tidak bisa dinilai (salah satu sisi kosong), bukan "cocok". */
function namesMatch(a, b) {
  if (!a || !b) return null;
  return normalizeText(a) === normalizeText(b);
}

function finding(field, severity, message) {
  return { field, severity, message };
}

/** 16 digit angka sesuai format NIK Indonesia. */
const NIK_PATTERN = /^\d{16}$/;

function evaluateKtp({ fields, application, applicant }) {
  const findings = [];

  // Tidak ada kolom NIK di gry_app_users/gry_applications untuk dibandingkan
  // (lihat sql/01-ddl.sql) -- di sini NIK hanya divalidasi formatnya, bukan
  // dicocokkan ke data lain, supaya staf tahu kalau OCR salah baca jumlah
  // digitnya.
  if (fields.nik) {
    const validFormat = NIK_PATTERN.test(String(fields.nik).trim());
    findings.push(
      validFormat
        ? finding('nik', 'info', `NIK terbaca: ${fields.nik}.`)
        : finding(
            'nik',
            'low',
            `NIK terbaca (${fields.nik}) tapi bukan 16 digit angka -- kemungkinan salah baca OCR.`
          )
    );
  } else {
    findings.push(finding('nik', 'low', 'NIK tidak terbaca dari KTP.'));
  }

  if (fields.birthDate) {
    const same = String(fields.birthDate) === String(application.birthDate);
    findings.push(
      same
        ? finding('birthDate', 'info', 'Tanggal lahir di KTP cocok dengan data pengajuan.')
        : finding(
            'birthDate',
            'high',
            `Tanggal lahir di KTP (${fields.birthDate}) berbeda dari data pengajuan (${application.birthDate}).`
          )
    );
  } else {
    findings.push(finding('birthDate', 'medium', 'Tanggal lahir tidak terbaca dari KTP.'));
  }

  const nameOk = namesMatch(fields.name, applicant?.name);
  if (nameOk === true) {
    findings.push(finding('name', 'info', 'Nama di KTP cocok dengan nama akun.'));
  } else if (nameOk === false) {
    findings.push(
      finding(
        'name',
        'medium',
        `Nama di KTP ("${fields.name}") berbeda dari nama akun ("${applicant?.name}").`
      )
    );
  } else {
    findings.push(finding('name', 'low', 'Nama tidak terbaca dari KTP.'));
  }

  return findings;
}

function evaluateSlipGaji({ fields, application }) {
  const findings = [];
  const formatRupiah = (value) => `Rp${Math.round(value).toLocaleString('id-ID')}`;

  // Model diminta memeriksa dulu apakah berkasnya benar tampak seperti slip
  // gaji (lihat prompt di GeminiDocumentExtractionService) -- false di sini
  // berarti staf mengunggah dokumen yang salah, bukan sekadar angka yang
  // tidak terbaca. Ini ditahan sebagai finding 'high' tersendiri karena
  // tidak ada gunanya membandingkan angka dari dokumen yang salah jenis.
  if (fields.isLikelyPayslip === false) {
    findings.push(
      finding(
        'documentType',
        'high',
        'Dokumen yang diunggah tampaknya BUKAN slip gaji -- periksa ulang berkas yang diunggah staf/nasabah.'
      )
    );
  }

  // Beberapa slip mencantumkan gaji bruto dan bersih sekaligus. Kalau
  // bruto-nya tercatat lebih kecil dari bersih, salah satu angka pasti salah
  // baca (gaji bersih tidak mungkin melebihi gaji bruto setelah potongan).
  if (fields.grossIncome != null && fields.monthlyIncome != null) {
    const gross = Number(fields.grossIncome);
    const net = Number(fields.monthlyIncome);
    if (Number.isFinite(gross) && Number.isFinite(net) && gross < net) {
      findings.push(
        finding(
          'grossIncome',
          'low',
          `Gaji bruto (${formatRupiah(gross)}) tercatat lebih kecil dari gaji bersih ` +
            `(${formatRupiah(net)}) -- kemungkinan salah baca OCR, periksa manual.`
        )
      );
    }
  }

  const declared = Number(application.monthlyIncome);
  const extracted = Number(fields.monthlyIncome);

  if (!Number.isFinite(extracted) || extracted <= 0) {
    findings.push(finding('monthlyIncome', 'medium', 'Angka gaji bersih/take-home pay tidak terbaca dari slip gaji.'));
    return findings;
  }
  if (!(declared > 0)) {
    // Data pengajuan sendiri yang tidak masuk akal -- di luar tanggung jawab
    // fungsi ini, tapi tetap dilaporkan supaya tidak diam-diam diabaikan.
    findings.push(
      finding('monthlyIncome', 'low', 'Gaji yang diklaim pada pengajuan tidak valid untuk dibandingkan.')
    );
    return findings;
  }

  const diffPercent = (Math.abs(extracted - declared) / declared) * 100;

  findings.push(
    diffPercent <= INCOME_TOLERANCE_PERCENT
      ? finding(
          'monthlyIncome',
          'info',
          `Gaji di slip (${formatRupiah(extracted)}) sesuai dengan yang diklaim (selisih ${diffPercent.toFixed(1)}%).`
        )
      : finding(
          'monthlyIncome',
          'high',
          `Gaji di slip (${formatRupiah(extracted)}) berbeda ${diffPercent.toFixed(1)}% dari yang ` +
            `diklaim nasabah (${formatRupiah(declared)}).`
        )
  );

  return findings;
}

function evaluateNpwp({ fields }) {
  if (!fields.npwp) {
    return [finding('npwp', 'low', 'Nomor NPWP tidak terbaca.')];
  }
  return [finding('npwp', 'info', `Nomor NPWP terbaca: ${fields.npwp}.`)];
}

const EVALUATOR_BY_TYPE = Object.freeze({
  [DOCUMENT_TYPE.KTP]: evaluateKtp,
  [DOCUMENT_TYPE.SLIP_GAJI]: evaluateSlipGaji,
  [DOCUMENT_TYPE.NPWP]: evaluateNpwp,
});

/**
 * @param {object} input
 * @param {string} input.docType
 * @param {Record<string, string|number|null>} input.fields  hasil ekstraksi
 * @param {{ birthDate: string, monthlyIncome: number }} input.application
 * @param {{ name: string }} [input.applicant]
 * @param {'high'|'medium'|'low'} [input.confidence]  keyakinan model terhadap ekstraksi
 * @returns {{
 *   findings: Array<{ field: string, severity: 'info'|'low'|'medium'|'high', message: string }>,
 *   suggestion: 'MATCH'|'REVIEW_NEEDED'
 * }}
 */
function evaluateExtraction({ docType, fields, application, applicant, confidence }) {
  const evaluator = EVALUATOR_BY_TYPE[docType];
  const findings = evaluator ? evaluator({ fields: fields ?? {}, application, applicant }) : [];

  if (confidence === 'low') {
    findings.push(
      finding(
        'extractionConfidence',
        'medium',
        'Keyakinan ekstraksi AI rendah -- hasil di atas sebaiknya ditinjau manual sebelum diputuskan.'
      )
    );
  }

  const worst = findings.reduce((acc, f) => Math.max(acc, SEVERITY_RANK[f.severity] ?? 0), 0);

  return {
    findings,
    suggestion: worst >= SEVERITY_RANK.medium ? 'REVIEW_NEEDED' : 'MATCH',
  };
}

export { evaluateExtraction, INCOME_TOLERANCE_PERCENT };
