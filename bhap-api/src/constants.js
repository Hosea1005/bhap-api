/**
 * Nilai yang juga dijaga constraint di 01-ddl.sql.
 *
 * Disalin ke sini supaya API bisa menolak lebih awal dengan pesan yang enak
 * dibaca. Database tetap penjaga terakhir: kalau keduanya tidak sepakat, yang
 * bocor akan ditangkap sebagai ORA-02290, dan itu bug yang harus diperbaiki di
 * file ini, bukan ditutup di handler.
 */

const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  // Analis Kredit: verifikasi dokumen, skor, lalu rekomendasi ke pemutus (L1).
  STAFF: 'STAFF',
  // Pemutus Kredit: keputusan akhir atas rekomendasi analis (L3).
  APPROVER: 'APPROVER',
  // Administrasi Kredit: jadwal akad dan SPK (R1-R4).
  CREDIT_ADMIN: 'CREDIT_ADMIN',
  NASABAH: 'NASABAH',
});

// Petugas cabang: wajib punya cabang dan hanya melihat pengajuan cabangnya.
const BRANCH_OFFICER_ROLES = Object.freeze([ROLES.STAFF, ROLES.APPROVER, ROLES.CREDIT_ADMIN]);
// Semua petugas internal (tampilan petugas: skor lengkap, data internal).
const OFFICER_ROLES = Object.freeze([...BRANCH_OFFICER_ROLES, ROLES.ADMIN]);

// ck_gry_applications_status
const APPLICATION_STATUS = Object.freeze({
  SUBMITTED: 'SUBMITTED',
  DOCUMENT_VERIFICATION: 'DOCUMENT_VERIFICATION',
  DOCUMENT_REVISION: 'DOCUMENT_REVISION',
  CREDIT_SCORING: 'CREDIT_SCORING',
  UNDER_REVIEW: 'UNDER_REVIEW',
  // Direkomendasikan analis, menunggu pemutus. Nasabah melihatnya sebagai UNDER_REVIEW.
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  // Disetujui pemutus (atau analis pada alur lama), menunggu jadwal akad.
  APPROVED: 'APPROVED',
  AKAD_SCHEDULED: 'AKAD_SCHEDULED',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
});

// "Sudah disetujui": sisa unit, approval rate, total plafon, histori prediksi.
const APPROVED_STATUSES = Object.freeze([
  APPLICATION_STATUS.APPROVED,
  APPLICATION_STATUS.AKAD_SCHEDULED,
  APPLICATION_STATUS.COMPLETED,
]);

// "Sudah diputus": status yang mewajibkan decided_at terisi
// (ck_gry_applications_decided, sql/20). Pengganti isFinal() untuk larangan
// konfirmasi dan skor ulang.
const DECIDED_STATUSES = Object.freeze([...APPROVED_STATUSES, APPLICATION_STATUS.REJECTED]);

// "Belum diputus": activeApplications di rekap kota dan cabang.
const UNDECIDED_STATUSES = Object.freeze([
  APPLICATION_STATUS.SUBMITTED,
  APPLICATION_STATUS.DOCUMENT_VERIFICATION,
  APPLICATION_STATUS.DOCUMENT_REVISION,
  APPLICATION_STATUS.CREDIT_SCORING,
  APPLICATION_STATUS.UNDER_REVIEW,
  APPLICATION_STATUS.PENDING_APPROVAL,
]);

// ck_gry_properties_status
const PROPERTY_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  SOLD: 'SOLD',
  INACTIVE: 'INACTIVE',
});

// Nilai filter status yang hanya berlaku untuk ADMIN di daftar properti.
const ADMIN_ONLY_PROPERTY_STATUSES = Object.freeze(['ALL', PROPERTY_STATUS.SOLD, PROPERTY_STATUS.INACTIVE]);

// "Masih berjalan": selama pengajuan ada di salah satu status ini, nasabah
// tidak boleh membuat pengajuan baru (409 ACTIVE_APPLICATION_EXISTS), dan
// properti tidak boleh dinonaktifkan. Termasuk APPROVED dan AKAD_SCHEDULED
// (keputusan K1): sengaja berbeda dari UNDECIDED_STATUSES.
const ACTIVE_APPLICATION_STATUSES = Object.freeze(
  Object.values(APPLICATION_STATUS).filter(
    (status) => status !== APPLICATION_STATUS.COMPLETED && status !== APPLICATION_STATUS.REJECTED
  )
);

// Unggah dokumen (J1) hanya boleh di status ini (handoff §8.1).
const UPLOADABLE_STATUSES = Object.freeze([
  APPLICATION_STATUS.SUBMITTED,
  APPLICATION_STATUS.DOCUMENT_VERIFICATION,
  APPLICATION_STATUS.DOCUMENT_REVISION,
]);

// ck_gry_documents_type. Empat jenis, semuanya wajib. Menambah jenis kelima
// berarti juga mengubah angka 4 pada aturan 4 di gry_cek_validasi.
const DOCUMENT_TYPE = Object.freeze({
  KTP: 'KTP',
  NPWP: 'NPWP',
  SLIP_GAJI: 'SLIP_GAJI',
  REKENING_KORAN: 'REKENING_KORAN',
});

// Jenis dokumen yang bisa dibaca AI (OCR saat unggah). REKENING_KORAN belum.
const EXTRACTABLE_DOCUMENT_TYPES = Object.freeze([DOCUMENT_TYPE.KTP, DOCUMENT_TYPE.NPWP, DOCUMENT_TYPE.SLIP_GAJI]);

// Jenis dokumen yang boleh dipakai ulang saat ajukan ulang (I1 reuseDocumentIds).
const REUSABLE_DOCUMENT_TYPES = Object.freeze([DOCUMENT_TYPE.KTP, DOCUMENT_TYPE.NPWP]);

// ck_gry_documents_verif
const DOCUMENT_STATUS = Object.freeze({
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
});

// ck_gry_applications_employment
const EMPLOYMENT_STATUS = Object.freeze({
  KARYAWAN_TETAP: 'KARYAWAN_TETAP',
  KARYAWAN_KONTRAK: 'KARYAWAN_KONTRAK',
  PNS_BUMN: 'PNS_BUMN',
  WIRASWASTA: 'WIRASWASTA',
  PROFESIONAL: 'PROFESIONAL',
});

// ck_gry_approvals_action
const APPROVAL_ACTION = Object.freeze({
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  REQUEST_REVISION: 'REQUEST_REVISION',
});

// ck_gry_scores_tier. Perhatikan namanya: risk_tier, bukan risk_level.
const RISK_TIER = Object.freeze({
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
});

// ck_gry_simulations_type
const SIMULATION_TYPE = Object.freeze({
  INSTALLMENT: 'INSTALLMENT',
  AFFORDABILITY: 'AFFORDABILITY',
});

// ck_gry_applications_marital
const MARITAL_STATUS = Object.freeze({
  BELUM_MENIKAH: 'BELUM_MENIKAH',
  MENIKAH: 'MENIKAH',
  CERAI: 'CERAI',
});

// ck_gry_applications_dp_source
const DP_SOURCE = Object.freeze({
  TABUNGAN: 'TABUNGAN',
  HIBAH_KELUARGA: 'HIBAH_KELUARGA',
  PENJUALAN_ASET: 'PENJUALAN_ASET',
  LAINNYA: 'LAINNYA',
});

// ck_gry_properties_type
const PROPERTY_TYPE = Object.freeze({
  RUMAH: 'RUMAH',
  RUKO: 'RUKO',
});

// ck_gry_properties_cert: sertifikat unit (F2).
const CERTIFICATE_TYPE = Object.freeze({
  SHM: 'SHM',
  SHGB: 'SHGB',
  SHMSRS: 'SHMSRS',
});

// ck_gry_properties_subsidy: "Status Properti" di F2, bukan status ketersediaan.
const SUBSIDY_STATUS = Object.freeze({
  SUBSIDI: 'SUBSIDI',
  NON_SUBSIDI: 'NON_SUBSIDI',
});

// ck_gry_status_history_event: baris timeline yang bukan perpindahan status.
const TIMELINE_EVENT = Object.freeze({
  DOCUMENT_UPLOADED: 'DOCUMENT_UPLOADED',
  DOCUMENT_VERIFIED: 'DOCUMENT_VERIFIED',
  DOCUMENT_REJECTED: 'DOCUMENT_REJECTED',
  // R2 RESCHEDULE: fromStatus = toStatus = AKAD_SCHEDULED.
  AKAD_RESCHEDULED: 'AKAD_RESCHEDULED',
});

// ck_gry_status_history_actor
const ACTOR_ROLE = Object.freeze({
  NASABAH: 'NASABAH',
  STAFF: 'STAFF',
  APPROVER: 'APPROVER',
  CREDIT_ADMIN: 'CREDIT_ADMIN',
  ADMIN: 'ADMIN',
  SYSTEM: 'SYSTEM',
});

// ck_gry_akad_schedules_status
const AKAD_SCHEDULE_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  RESCHEDULED: 'RESCHEDULED',
  DONE: 'DONE',
  INACTIVE: 'INACTIVE',
});

// R2 PATCH /applications/:id/akad
const AKAD_ACTION = Object.freeze({
  RESCHEDULE: 'RESCHEDULE',
  COMPLETE: 'COMPLETE',
});

// R1/R2: jadwal akad minimal H+3 (tanggal WIB), Senin-Jumat, 08.00-15.00 WIB
// (15.00 tepat masih boleh). Libur nasional tidak dicek.
const AKAD_RULES = Object.freeze({
  minDaysAhead: 3,
  // Paling lambat H+30 (tanggal WIB): SPK berlaku 30 hari sejak terbit, jadi
  // akad sesudahnya jatuh saat SPK sudah kedaluwarsa. Sama dengan dashboard.
  maxDaysAhead: 30,
  firstMinuteWib: 8 * 60,
  lastMinuteWib: 15 * 60,
});

// Masa berlaku SPK yang dicetak di PDF.
const CREDIT_LETTER_VALID_DAYS = 30;

// ck_gry_audit_logs_entity
const AUDIT_ENTITY = Object.freeze({
  RATE: 'RATE',
  SIMULATION_PARAMETER: 'SIMULATION_PARAMETER',
  PROPERTY: 'PROPERTY',
  USER: 'USER',
});

const ATTENTION_TYPE = Object.freeze({
  PROPERTY_NO_PHOTO: 'PROPERTY_NO_PHOTO',
  PROPERTY_DRAFT: 'PROPERTY_DRAFT',
  NO_ACTIVE_RATE: 'NO_ACTIVE_RATE',
  PKS_EXPIRED: 'PKS_EXPIRED',
  PARAMETER_CHANGED: 'PARAMETER_CHANGED',
  // Jumlah cabang aktif tanpa akun aktif ber-role tersebut.
  NO_ACTIVE_APPROVER: 'NO_ACTIVE_APPROVER',
  NO_ACTIVE_CREDIT_ADMIN: 'NO_ACTIVE_CREDIT_ADMIN',
});

// N1 type, diturunkan dari status tujuan.
const NOTIFICATION_TYPE = Object.freeze({
  APPLICATION_SUBMITTED: 'APPLICATION_SUBMITTED',
  DOCUMENT_VERIFICATION: 'DOCUMENT_VERIFICATION',
  REVISION_REQUESTED: 'REVISION_REQUESTED',
  CREDIT_SCORING: 'CREDIT_SCORING',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  AKAD_SCHEDULED: 'AKAD_SCHEDULED',
  AKAD_RESCHEDULED: 'AKAD_RESCHEDULED',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
});

const CONFIRMATION_CHANNEL = Object.freeze({ WONDR_PUSH: 'WONDR_PUSH', WONDR_PIN: 'WONDR_PIN' });
const CONFIRMATION_STATUS = Object.freeze({
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  EXPIRED: 'EXPIRED',
  DECLINED: 'DECLINED',
});
const CONFIRMATION_TTL_SECONDS = 120;
// B1: konfirmasi APPROVED harus dipakai POST /applications paling lama 10 menit sesudah disetujui.
const CONFIRMATION_USE_WINDOW_SECONDS = 600;

/**
 * Dokumen wajib per status pekerjaan (handoff §5: keempatnya wajib untuk
 * semua). Bentuk objeknya dipertahankan supaya daftar per pekerjaan bisa
 * dibedakan nanti tanpa mengubah kode yang memakainya.
 */
const ALL_DOCS = Object.freeze(['KTP', 'NPWP', 'SLIP_GAJI', 'REKENING_KORAN']);
const DOKUMEN_WAJIB = Object.freeze({
  KARYAWAN_TETAP: ALL_DOCS,
  KARYAWAN_KONTRAK: ALL_DOCS,
  PNS_BUMN: ALL_DOCS,
  PROFESIONAL: ALL_DOCS,
  WIRASWASTA: ALL_DOCS,
});

// Cadangan bila gry_simulation_parameters belum ada barisnya. Nilai resmi
// dibaca dari tabel itu (G4) dan diubah ADMIN lewat G5.
const DEFAULT_SIMULATION_PARAMETERS = Object.freeze({
  dsrLimitPercent: 40,
  dpMinPercent: 10,
  dpMaxPercent: 90,
  tenorMinMonths: 12,
  tenorMaxMonths: 360,
  minAgeYears: 21,
  maxFileSizeBytes: 5_242_880,
  previewDpPercent: 20,
  previewTenorMonths: 240,
  previewRatesId: 1,
});

const APPLICANT_MIN_AGE_YEARS = DEFAULT_SIMULATION_PARAMETERS.minAgeYears;
const REVISION_DUE_DAYS = 7;

// Push notification: hanya token yang didaftarkan ulang dalam 60 hari terakhir
// yang ikut di event (aplikasi mobile mendaftarkan ulang setiap dibuka), dan
// paling banyak 10 perangkat terbaru per nasabah.
const PUSH_TOKEN_MAX_AGE_DAYS = 60;
const PUSH_MAX_DEVICES = 10;

// Kategori pengumuman (koleksi Firestore `announcements`).
const ANNOUNCEMENT_CATEGORY = Object.freeze({
  INFO: 'INFO',
  PROMO: 'PROMO',
  MAINTENANCE: 'MAINTENANCE',
});

export {
  ROLES,
  BRANCH_OFFICER_ROLES,
  OFFICER_ROLES,
  APPROVED_STATUSES,
  UNDECIDED_STATUSES,
  AKAD_SCHEDULE_STATUS,
  AKAD_ACTION,
  AKAD_RULES,
  CREDIT_LETTER_VALID_DAYS,
  ANNOUNCEMENT_CATEGORY,
  APPLICATION_STATUS,
  DECIDED_STATUSES,
  PROPERTY_STATUS,
  ADMIN_ONLY_PROPERTY_STATUSES,
  DOCUMENT_TYPE,
  EXTRACTABLE_DOCUMENT_TYPES,
  DOCUMENT_STATUS,
  EMPLOYMENT_STATUS,
  APPROVAL_ACTION,
  RISK_TIER,
  SIMULATION_TYPE,
  DOKUMEN_WAJIB,
  APPLICANT_MIN_AGE_YEARS,
  ACTIVE_APPLICATION_STATUSES,
  UPLOADABLE_STATUSES,
  REUSABLE_DOCUMENT_TYPES,
  MARITAL_STATUS,
  DP_SOURCE,
  PROPERTY_TYPE,
  CERTIFICATE_TYPE,
  SUBSIDY_STATUS,
  TIMELINE_EVENT,
  ACTOR_ROLE,
  AUDIT_ENTITY,
  ATTENTION_TYPE,
  NOTIFICATION_TYPE,
  CONFIRMATION_CHANNEL,
  CONFIRMATION_STATUS,
  CONFIRMATION_TTL_SECONDS,
  CONFIRMATION_USE_WINDOW_SECONDS,
  DEFAULT_SIMULATION_PARAMETERS,
  REVISION_DUE_DAYS,
  PUSH_TOKEN_MAX_AGE_DAYS,
  PUSH_MAX_DEVICES,
};
