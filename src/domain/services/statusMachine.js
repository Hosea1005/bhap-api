'use strict';

const { APPLICATION_STATUS, DECIDED_STATUSES } = require('../constants');
const { InvalidStateTransitionError } = require('../errors');

const S = APPLICATION_STATUS;

/**
 * Transisi status pengajuan yang sah.
 *
 * Satu tabel, satu fungsi pemeriksa. Aturan ini sengaja tidak ditulis sebagai
 * rangkaian if di dalam handler: aturan yang disalin ke beberapa tempat akan
 * berbeda setelah perubahan pertama, dan yang satu lupa diubah adalah yang
 * meloloskan transisi terlarang.
 *
 * Satu-satunya jalur mundur adalah permintaan perbaikan dari UNDER_REVIEW
 * kembali ke DOCUMENT_VERIFICATION. APPROVED dan REJECTED tidak punya transisi
 * keluar.
 */
const TRANSITIONS = Object.freeze({
  [S.SUBMITTED]: Object.freeze([S.DOCUMENT_VERIFICATION]),
  [S.DOCUMENT_VERIFICATION]: Object.freeze([S.CREDIT_SCORING]),
  [S.CREDIT_SCORING]: Object.freeze([S.UNDER_REVIEW]),
  [S.UNDER_REVIEW]: Object.freeze([S.APPROVED, S.REJECTED, S.DOCUMENT_VERIFICATION]),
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

/** Status tujuan untuk setiap aksi keputusan STAFF. */
function statusForAction(action) {
  switch (action) {
    case 'APPROVE':
      return S.APPROVED;
    case 'REJECT':
      return S.REJECTED;
    case 'REQUEST_REVISION':
      return S.DOCUMENT_VERIFICATION;
    default:
      throw new TypeError(`Aksi keputusan tidak dikenal: ${action}`);
  }
}

module.exports = {
  TRANSITIONS,
  INITIAL_STATUS,
  canTransition,
  assertTransition,
  isFinal,
  requiresDecidedAt,
  statusForAction,
};
