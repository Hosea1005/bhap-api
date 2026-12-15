import { APPLICATION_STATUS, DECIDED_STATUSES } from '../constants.js';
import { InvalidStateTransitionError } from '../errors/index.js';

const S = APPLICATION_STATUS;

/**
 * Transisi status pengajuan yang sah (handoff §8.1).
 *
 * Satu tabel, satu fungsi pemeriksa. Aturan ini sengaja tidak ditulis sebagai
 * rangkaian if di dalam handler: aturan yang disalin ke beberapa tempat akan
 * berbeda setelah perubahan pertama, dan yang satu lupa diubah adalah yang
 * meloloskan transisi terlarang.
 *
 *   SUBMITTED             -> DOCUMENT_VERIFICATION  (J1 pertama, SYSTEM)
 *   SUBMITTED             -> REJECTED               (L1 REJECT lebih awal, STAFF)
 *   DOCUMENT_VERIFICATION -> DOCUMENT_REVISION      (J4 REJECTED, STAFF)
 *   DOCUMENT_VERIFICATION -> CREDIT_SCORING         (keempat dokumen VERIFIED, SYSTEM)
 *   DOCUMENT_VERIFICATION -> REJECTED               (L1 REJECT lebih awal, STAFF)
 *   DOCUMENT_REVISION     -> DOCUMENT_VERIFICATION  (J5, NASABAH)
 *   DOCUMENT_REVISION     -> REJECTED               (tenggat lewat SYSTEM, atau L1 REJECT STAFF)
 *   CREDIT_SCORING        -> UNDER_REVIEW           (K1)
 *   UNDER_REVIEW          -> APPROVED | REJECTED | DOCUMENT_REVISION (L1, STAFF)
 *
 * APPROVED dan REJECTED final.
 */
const TRANSITIONS = Object.freeze({
  [S.SUBMITTED]: Object.freeze([S.DOCUMENT_VERIFICATION, S.REJECTED]),
  [S.DOCUMENT_VERIFICATION]: Object.freeze([S.DOCUMENT_REVISION, S.CREDIT_SCORING, S.REJECTED]),
  [S.DOCUMENT_REVISION]: Object.freeze([S.DOCUMENT_VERIFICATION, S.REJECTED]),
  [S.CREDIT_SCORING]: Object.freeze([S.UNDER_REVIEW]),
  [S.UNDER_REVIEW]: Object.freeze([S.APPROVED, S.REJECTED, S.DOCUMENT_REVISION]),
  [S.APPROVED]: Object.freeze([]),
  [S.REJECTED]: Object.freeze([]),
});

/** Status pertama saat pengajuan dibuat. */
const INITIAL_STATUS = S.SUBMITTED;

function canTransition(from, to) {
  const allowed = TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

/** Melempar InvalidStateTransitionError kalau transisinya tidak sah. */
function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new InvalidStateTransitionError(from, to);
  }
}

function isFinal(status) {
  return TRANSITIONS[status]?.length === 0;
}

/**
 * Apakah status ini mewajibkan decided_at terisi.
 * Dipaksakan juga oleh ck_gry_applications_decided, jadi salah di sini
 * berakhir sebagai ORA-02290, bukan sebagai data yang lolos.
 */
function requiresDecidedAt(status) {
  return DECIDED_STATUSES.includes(status);
}

/**
 * Status asal yang boleh menerima setiap aksi keputusan STAFF (L1).
 *
 * APPROVE dan REQUEST_REVISION hanya saat UNDER_REVIEW: keduanya butuh skor
 * dan dokumen lengkap. REJECT boleh lebih awal (mis. dokumen palsu atau
 * pemohon jelas tidak memenuhi syarat), tetapi tidak dari CREDIT_SCORING yang
 * hanya status sistem sesaat. DOCUMENT_VERIFICATION -> DOCUMENT_REVISION tetap
 * jalur J4 (dokumen ditolak), bukan keputusan.
 */
const DECISION_SOURCES = Object.freeze({
  APPROVE: Object.freeze([S.UNDER_REVIEW]),
  REQUEST_REVISION: Object.freeze([S.UNDER_REVIEW]),
  REJECT: Object.freeze([S.SUBMITTED, S.DOCUMENT_VERIFICATION, S.DOCUMENT_REVISION, S.UNDER_REVIEW]),
});

/** Apakah aksi keputusan boleh diambil di status ini. */
function canDecide(status, action) {
  return DECISION_SOURCES[action]?.includes(status) ?? false;
}

/** Status tujuan untuk setiap aksi keputusan STAFF. */
function statusForAction(action) {
  switch (action) {
    case 'APPROVE':
      return S.APPROVED;
    case 'REJECT':
      return S.REJECTED;
    case 'REQUEST_REVISION':
      return S.DOCUMENT_REVISION;
    default:
      throw new TypeError(`Aksi keputusan tidak dikenal: ${action}`);
  }
}

export {
  TRANSITIONS,
  DECISION_SOURCES,
  canDecide,
  INITIAL_STATUS,
  canTransition,
  assertTransition,
  isFinal,
  requiresDecidedAt,
  statusForAction,
};
