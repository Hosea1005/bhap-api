'use strict';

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
  STAFF: 'STAFF',
  NASABAH: 'NASABAH',
});

// ck_gry_applications_status
const APPLICATION_STATUS = Object.freeze({
  SUBMITTED: 'SUBMITTED',
  DOCUMENT_VERIFICATION: 'DOCUMENT_VERIFICATION',
  CREDIT_SCORING: 'CREDIT_SCORING',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
});

// Status yang mewajibkan decided_at terisi (ck_gry_applications_decided).
const DECIDED_STATUSES = Object.freeze([
  APPLICATION_STATUS.APPROVED,
  APPLICATION_STATUS.REJECTED,
]);

// ck_gry_properties_status
const PROPERTY_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  SOLD: 'SOLD',
  INACTIVE: 'INACTIVE',
});

// ck_gry_documents_type. Hanya tiga. Menambah jenis keempat berarti juga
// mengubah angka 3 pada aturan 4 di gry_cek_validasi (05-laporan.sql).
const DOCUMENT_TYPE = Object.freeze({
  KTP: 'KTP',
  NPWP: 'NPWP',
  SLIP_GAJI: 'SLIP_GAJI',
});

// ck_gry_documents_verif
const DOCUMENT_STATUS = Object.freeze({
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
});

// ck_gry_applications_employment
const EMPLOYMENT_STATUS = Object.freeze({
  KARYAWAN_TETAP: 'KARYAWAN_TETAP',
  KARYAWAN_KONTRAK: 'KARYAWAN_KONTRAK',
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

/**
 * Dokumen wajib per status pekerjaan.
 *
 * Keempatnya sama karena ck_gry_documents_type hanya mengizinkan tiga jenis.
 * Bentuk objeknya dipertahankan supaya ketika jenis dokumen bertambah, yang
 * berubah hanya konstanta ini, bukan struktur kode yang memakainya.
 */
const DOKUMEN_WAJIB = Object.freeze({
  KARYAWAN_TETAP: Object.freeze(['KTP', 'NPWP', 'SLIP_GAJI']),
  KARYAWAN_KONTRAK: Object.freeze(['KTP', 'NPWP', 'SLIP_GAJI']),
  PROFESIONAL: Object.freeze(['KTP', 'NPWP', 'SLIP_GAJI']),
  WIRASWASTA: Object.freeze(['KTP', 'NPWP', 'SLIP_GAJI']),
});

const UPLOAD = Object.freeze({
  allowedMimeTypes: Object.freeze(['image/jpeg', 'image/png', 'application/pdf']),
  extensionByMime: Object.freeze({
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'application/pdf': '.pdf',
  }),
});

const PAGINATION = Object.freeze({
  defaultPage: 1,
  defaultPageSize: 20,
  maxPageSize: 100,
});

const APPLICANT_MIN_AGE_YEARS = 21;

module.exports = {
  ROLES,
  APPLICATION_STATUS,
  DECIDED_STATUSES,
  PROPERTY_STATUS,
  DOCUMENT_TYPE,
  DOCUMENT_STATUS,
  EMPLOYMENT_STATUS,
  APPROVAL_ACTION,
  RISK_TIER,
  SIMULATION_TYPE,
  DOKUMEN_WAJIB,
  UPLOAD,
  PAGINATION,
  APPLICANT_MIN_AGE_YEARS,
};
