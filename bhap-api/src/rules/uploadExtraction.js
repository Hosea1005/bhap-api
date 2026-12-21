/**
 * Bentuk respons OCR saat unggah (POST /documents/extract).
 *
 * Hanya field yang dikenal per jenis dokumen yang diteruskan ke klien; field
 * lain yang mungkin dikarang model dibuang. Nilai yang tidak terbaca = null.
 */
import { EXTRACTABLE_DOCUMENT_TYPES } from '../constants.js';
import { matchesDocType, normalizeDetectedType } from './documentContentCheck.js';

const EXTRACTABLE_FIELDS = Object.freeze({
  KTP: Object.freeze([
    'nik', 'name', 'placeOfBirth', 'birthDate', 'gender', 'bloodType', 'address', 'rtRw',
    'village', 'district', 'religion', 'maritalStatus', 'occupation', 'nationality', 'validUntil',
  ]),
  NPWP: Object.freeze(['npwp', 'name']),
  SLIP_GAJI: Object.freeze(['isLikelyPayslip', 'name', 'grossIncome', 'monthlyIncome']),
});

function pickFields(docType, raw = {}) {
  const out = {};
  for (const key of EXTRACTABLE_FIELDS[docType] ?? []) {
    const value = raw?.[key];
    out[key] = value === undefined || value === '' ? null : value;
  }
  return out;
}

/**
 * @param {{ docType: string, extraction: { fields: object, confidence: string, warnings: string[] } }} input
 */
function toUploadExtraction({ docType, extraction }) {
  const fields = pickFields(docType, extraction.fields);
  const notPayslip = docType === 'SLIP_GAJI' && fields.isLikelyPayslip === false;
  const matches = notPayslip ? false : matchesDocType(docType, extraction.detectedType);
  const anyValue = Object.entries(fields).some(([key, value]) => key !== 'isLikelyPayslip' && value !== null);
  return {
    docType,
    readable: anyValue && matches !== false,
    detectedType: normalizeDetectedType(extraction.detectedType),
    // false = berkas bukan jenis yang dipilih; null = tidak bisa dinilai.
    matchesDocType: matches,
    fields,
    confidence: extraction.confidence ?? 'low',
    warnings: Array.isArray(extraction.warnings) ? extraction.warnings : [],
    fileStored: false,
  };
}

export { EXTRACTABLE_DOCUMENT_TYPES, EXTRACTABLE_FIELDS, toUploadExtraction };
