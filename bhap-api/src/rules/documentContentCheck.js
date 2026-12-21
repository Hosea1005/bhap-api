/**
 * Menilai apakah isi berkas sesuai jenis dokumen yang dipilih nasabah, dari
 * hasil klasifikasi AI (DocumentExtractionService.classify).
 *
 * Hanya menolak bila AI yakin. Keyakinan rendah atau jawaban tak dikenal
 * diloloskan: petugas tetap memverifikasi tiap dokumen (J4), dan menolak
 * dokumen asli karena AI ragu lebih merugikan nasabah.
 */
import { DOCUMENT_TYPE } from '../constants.js';

const DETECTED_OTHER = 'OTHER';
const DETECTED_UNREADABLE = 'UNREADABLE';
const DETECTABLE_TYPES = Object.freeze([
  ...Object.values(DOCUMENT_TYPE),
  DETECTED_OTHER,
  DETECTED_UNREADABLE,
]);

/** @returns {string|null} jenis yang dikenal, atau null */
function normalizeDetectedType(value) {
  const type = String(value ?? '').trim().toUpperCase();
  return DETECTABLE_TYPES.includes(type) ? type : null;
}

/** @returns {boolean|null} null = tidak bisa dinilai */
function matchesDocType(docType, detectedType) {
  const detected = normalizeDetectedType(detectedType);
  if (!detected || detected === DETECTED_UNREADABLE) return null;
  return detected === docType;
}

/**
 * @param {{ docType: string, detectedType: string, confidence: string }} input
 * @returns {{ reason: 'DOCUMENT_MISMATCH'|'UNREADABLE', detectedType: string }|null}
 */
function findContentIssue({ docType, detectedType, confidence }) {
  const detected = normalizeDetectedType(detectedType);
  if (!detected || !['high', 'medium'].includes(confidence)) return null;
  if (detected === DETECTED_UNREADABLE) return { reason: 'UNREADABLE', detectedType: detected };
  return detected === docType ? null : { reason: 'DOCUMENT_MISMATCH', detectedType: detected };
}

export { DETECTABLE_TYPES, normalizeDetectedType, matchesDocType, findContentIssue };
