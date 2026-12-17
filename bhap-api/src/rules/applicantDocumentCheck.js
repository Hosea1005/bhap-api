import { DOCUMENT_TYPE } from '../constants.js';

/**
 * Tampilan NASABAH untuk hasil asisten AI dokumen
 * (POST /applications/:id/documents/:docId/assist).
 *
 * Staf menerima temuan lengkap dari documentMatch.js: nilai yang terbaca
 * (termasuk NIK utuh), angka gaji, persen selisih, dan saran verifikasi.
 * Nasabah hanya perlu tahu apakah dokumennya terbaca jelas dan apakah ada
 * yang berbeda dengan form, supaya bisa mengunggah ulang sebelum diperiksa
 * petugas. Karena itu di sini:
 *
 *   - tidak ada nilai hasil baca (NIK, nama, angka gaji) dan tidak ada
 *     persen selisih atau ambang toleransi;
 *   - tidak ada `suggestion` staf (MATCH/REVIEW_NEEDED);
 *   - pesan ditulis untuk nasabah, bukan untuk staf.
 *
 * Fungsi murni.
 */

/** Jenis dokumen yang dibaca asisten AI. Rekening koran belum didukung. */
const ASSISTED_DOCUMENT_TYPES = Object.freeze([DOCUMENT_TYPE.KTP, DOCUMENT_TYPE.SLIP_GAJI, DOCUMENT_TYPE.NPWP]);

const CHECK = Object.freeze({
  OK: 'OK',
  UNREADABLE: 'UNREADABLE',
  MISMATCH: 'MISMATCH',
  WRONG_DOCUMENT: 'WRONG_DOCUMENT',
  UNCLEAR: 'UNCLEAR',
});

const LABEL = Object.freeze({
  nik: 'NIK',
  name: 'Nama',
  birthDate: 'Tanggal lahir',
  monthlyIncome: 'Angka gaji',
  grossIncome: 'Angka gaji',
  npwp: 'Nomor NPWP',
});

const OK_MESSAGE = Object.freeze({
  nik: 'NIK terbaca dengan jelas.',
  name: 'Nama sesuai dengan nama akunmu.',
  birthDate: 'Tanggal lahir sesuai dengan data pengajuanmu.',
  monthlyIncome: 'Gaji di slip sesuai dengan yang kamu isi di form.',
  npwp: 'Nomor NPWP terbaca dengan jelas.',
});

const MISMATCH_MESSAGE = Object.freeze({
  nik: 'NIK yang terbaca tidak lengkap. Pastikan foto KTP jelas dan tidak terpotong.',
  name: 'Nama di dokumen berbeda dengan nama akunmu. Petugas akan memeriksanya.',
  birthDate: 'Tanggal lahir di KTP berbeda dengan yang kamu isi di form. Petugas akan memeriksanya.',
  monthlyIncome: 'Gaji di slip berbeda dengan yang kamu isi di form. Petugas akan memeriksanya.',
  grossIncome: 'Angka gaji di slip kurang jelas terbaca. Pastikan rincian gaji terlihat jelas.',
});

const UNREADABLE_SUFFIX = 'Pastikan berkas jelas, tidak buram, dan tidak terpotong.';

const RESULT_MESSAGE = Object.freeze({
  CLEAR: 'Dokumen terbaca jelas dan sesuai dengan data pengajuanmu.',
  NEEDS_ATTENTION: 'Ada yang perlu diperhatikan pada dokumen ini.',
});

const REUPLOAD_TIP = 'Kamu bisa mengunggah ulang dokumen ini sebelum diperiksa petugas.';
const DISCLAIMER = 'Pemeriksaan otomatis untuk membantumu. Verifikasi resmi tetap dilakukan petugas.';

function statusOf(f) {
  if (f.field === 'documentType') return CHECK.WRONG_DOCUMENT;
  if (f.field === 'extractionConfidence') return CHECK.UNCLEAR;
  if (f.severity === 'info') return CHECK.OK;
  if (/tidak terbaca/i.test(f.message)) return CHECK.UNREADABLE;
  return CHECK.MISMATCH;
}

function messageOf(field, status, docType) {
  switch (status) {
    case CHECK.OK:
      return OK_MESSAGE[field] ?? `${LABEL[field] ?? 'Data'} sesuai.`;
    case CHECK.UNREADABLE:
      return `${LABEL[field] ?? 'Data'} tidak terbaca. ${UNREADABLE_SUFFIX}`;
    case CHECK.WRONG_DOCUMENT:
      return docType === DOCUMENT_TYPE.SLIP_GAJI
        ? 'Berkas ini tampaknya bukan slip gaji. Unggah slip gaji yang benar.'
        : 'Berkas ini tampaknya bukan jenis dokumen yang diminta.';
    case CHECK.UNCLEAR:
      return 'Dokumen kurang jelas terbaca. Sebaiknya unggah ulang dengan foto atau pindaian yang lebih jelas.';
    default:
      return MISMATCH_MESSAGE[field] ?? `${LABEL[field] ?? 'Data'} perlu diperiksa petugas.`;
  }
}

/**
 * @param {object} input
 * @param {{documentsId: number, docType: string, verificationStatus?: string}} input.document
 * @param {Array<{field: string, severity: string, message: string}>} input.findings  dari evaluateExtraction
 * @param {'MATCH'|'REVIEW_NEEDED'} input.suggestion
 * @param {'high'|'medium'|'low'} input.confidence
 * @param {boolean} input.canReupload  pengajuan masih menerima unggahan
 */
function toApplicantDocumentCheck({ document, findings, suggestion, confidence, canReupload }) {
  const checks = findings.map((f) => {
    const status = statusOf(f);
    return { field: f.field, status, message: messageOf(f.field, status, document.docType) };
  });
  const result = suggestion === 'MATCH' ? 'CLEAR' : 'NEEDS_ATTENTION';
  const fixable = checks.some((c) => c.status !== CHECK.OK && c.status !== CHECK.MISMATCH) ||
    checks.some((c) => c.field === 'nik' && c.status === CHECK.MISMATCH);

  return {
    documentsId: document.documentsId,
    docType: document.docType,
    result,
    message: RESULT_MESSAGE[result],
    readability: confidence ?? null,
    checks,
    nextStep: result === 'NEEDS_ATTENTION' && fixable && canReupload ? REUPLOAD_TIP : null,
    disclaimer: DISCLAIMER,
  };
}

export { toApplicantDocumentCheck, ASSISTED_DOCUMENT_TYPES, CHECK as DOCUMENT_CHECK };
