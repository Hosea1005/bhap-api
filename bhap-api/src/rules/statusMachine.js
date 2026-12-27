import { APPLICATION_STATUS, APPROVED_STATUSES, DECIDED_STATUSES, ROLES } from '../constants.js';
import { InvalidStateTransitionError } from '../errors/index.js';

const S = APPLICATION_STATUS;

/**
 * Transisi status pengajuan yang sah (handoff §8.1, dokumen 35 §2).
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
 *   DOCUMENT_REVISION     -> REJECTED               (L1 REJECT, STAFF)
 *   CREDIT_SCORING        -> UNDER_REVIEW           (K1)
 *   UNDER_REVIEW          -> PENDING_APPROVAL | REJECTED | DOCUMENT_REVISION (L1, STAFF)
 *   PENDING_APPROVAL      -> APPROVED | UNDER_REVIEW | REJECTED              (L3, APPROVER)
 *   APPROVED              -> AKAD_SCHEDULED         (R1, CREDIT_ADMIN)
 *   AKAD_SCHEDULED        -> COMPLETED              (R2 COMPLETE, CREDIT_ADMIN)
 *
 * UNDER_REVIEW -> APPROVED sudah tidak ada. Setelah APPROVED tidak ada jalan
 * mundur (tidak ada batal, tolak, atau revisi). COMPLETED dan REJECTED final.
 * Ubah jadwal akad (AKAD_SCHEDULED -> AKAD_SCHEDULED) bukan perpindahan
 * status, jadi tidak ada di tabel ini.
 */
const TRANSITIONS = Object.freeze({
  [S.SUBMITTED]: Object.freeze([S.DOCUMENT_VERIFICATION, S.REJECTED]),
  [S.DOCUMENT_VERIFICATION]: Object.freeze([S.DOCUMENT_REVISION, S.CREDIT_SCORING, S.REJECTED]),
  [S.DOCUMENT_REVISION]: Object.freeze([S.DOCUMENT_VERIFICATION, S.REJECTED]),
  [S.CREDIT_SCORING]: Object.freeze([S.UNDER_REVIEW]),
  [S.UNDER_REVIEW]: Object.freeze([S.PENDING_APPROVAL, S.REJECTED, S.DOCUMENT_REVISION]),
  [S.PENDING_APPROVAL]: Object.freeze([S.APPROVED, S.UNDER_REVIEW, S.REJECTED]),
  [S.APPROVED]: Object.freeze([S.AKAD_SCHEDULED]),
  [S.AKAD_SCHEDULED]: Object.freeze([S.COMPLETED]),
  [S.COMPLETED]: Object.freeze([]),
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

/** Tidak punya transisi keluar lagi: COMPLETED dan REJECTED. */
function isFinal(status) {
  return TRANSITIONS[status]?.length === 0;
}

/**
 * Sudah ada keputusan akhir (disetujui atau ditolak). Dipakai untuk larangan
 * konfirmasi wondr dan skor ulang: APPROVED tidak lagi final, tetapi tetap
 * sudah diputus.
 */
function isDecided(status) {
  return DECIDED_STATUSES.includes(status);
}

/** APPROVED, AKAD_SCHEDULED, atau COMPLETED. */
function isApproved(status) {
  return APPROVED_STATUSES.includes(status);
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
 * Perlakuan decided_at untuk satu perpindahan status:
 *   'keep'  -> dari status "sudah diputus" ke status "sudah diputus"
 *              (R1 APPROVED -> AKAD_SCHEDULED, R2 -> COMPLETED): nilai lama
 *              adalah waktu keputusan pemutus dan tidak boleh berubah;
 *   'set'   -> masuk status "sudah diputus": jam database;
 *   'clear' -> selain itu: NULL.
 * @returns {'keep'|'set'|'clear'}
 */
function decidedAtChange(from, to) {
  if (requiresDecidedAt(to)) return requiresDecidedAt(from) ? 'keep' : 'set';
  return 'clear';
}

/**
 * Status asal yang boleh menerima setiap aksi keputusan, per role pemutus.
 *
 * STAFF (L1): APPROVE dan REQUEST_REVISION hanya saat UNDER_REVIEW: keduanya
 * butuh skor dan dokumen lengkap. REJECT boleh lebih awal (mis. dokumen palsu
 * atau pemohon jelas tidak memenuhi syarat), tetapi tidak dari CREDIT_SCORING
 * yang hanya status sistem sesaat, dan tidak dari PENDING_APPROVAL (sudah di
 * tangan pemutus). DOCUMENT_VERIFICATION -> DOCUMENT_REVISION tetap jalur J4
 * (dokumen ditolak), bukan keputusan.
 *
 * APPROVER (L3): ketiga aksi hanya saat PENDING_APPROVAL.
 */
const DECISION_SOURCES = Object.freeze({
  [ROLES.STAFF]: Object.freeze({
    APPROVE: Object.freeze([S.UNDER_REVIEW]),
    REQUEST_REVISION: Object.freeze([S.UNDER_REVIEW]),
    REJECT: Object.freeze([S.SUBMITTED, S.DOCUMENT_VERIFICATION, S.DOCUMENT_REVISION, S.UNDER_REVIEW]),
  }),
  [ROLES.APPROVER]: Object.freeze({
    APPROVE: Object.freeze([S.PENDING_APPROVAL]),
    REQUEST_REVISION: Object.freeze([S.PENDING_APPROVAL]),
    REJECT: Object.freeze([S.PENDING_APPROVAL]),
  }),
});

/** Status tujuan setiap aksi keputusan, per role pemutus. */
const ACTION_TARGETS = Object.freeze({
  [ROLES.STAFF]: Object.freeze({
    APPROVE: S.PENDING_APPROVAL,
    REJECT: S.REJECTED,
    REQUEST_REVISION: S.DOCUMENT_REVISION,
  }),
  [ROLES.APPROVER]: Object.freeze({
    APPROVE: S.APPROVED,
    REJECT: S.REJECTED,
    REQUEST_REVISION: S.UNDER_REVIEW,
  }),
});

/** Apakah aksi keputusan boleh diambil di status ini oleh role tersebut. */
function canDecide(status, action, role = ROLES.STAFF) {
  return DECISION_SOURCES[role]?.[action]?.includes(status) ?? false;
}

/** Status tujuan untuk setiap aksi keputusan (default: STAFF, L1). */
function statusForAction(action, role = ROLES.STAFF) {
  const to = ACTION_TARGETS[role]?.[action];
  if (!to) throw new TypeError(`Aksi keputusan tidak dikenal: ${role} ${action}`);
  return to;
}

/**
 * Status yang dilihat nasabah. PENDING_APPROVAL tampil sebagai UNDER_REVIEW:
 * bolak-balik internal analis <-> pemutus tidak diperlihatkan (35 §5).
 */
function statusForApplicant(status) {
  return status === S.PENDING_APPROVAL ? S.UNDER_REVIEW : status;
}

export {
  TRANSITIONS,
  DECISION_SOURCES,
  canDecide,
  INITIAL_STATUS,
  canTransition,
  assertTransition,
  isFinal,
  isDecided,
  isApproved,
  requiresDecidedAt,
  decidedAtChange,
  statusForAction,
  statusForApplicant,
};
