import { ROLES, BRANCH_OFFICER_ROLES, OFFICER_ROLES } from '../constants.js';

/**
 * Pengguna sistem.
 *
 * passwordHash disimpan di properti privat (#) sehingga tidak ikut terbawa
 * JSON.stringify dan tidak bisa bocor ke response karena lupa dibuang di satu
 * endpoint. Bentuk hash memberi tahu penyerang algoritma dan cost yang dipakai,
 * jadi penjagaannya dibuat struktural, bukan bergantung pada ketelitian.
 */
class User {
  #passwordHash;

  constructor({
    appUsersId,
    name,
    email,
    passwordHash,
    role,
    phone = null,
    isActive = true,
    createdAt = null,
    updatedAt = null,
    dataConsentAt = null,
    branchesId = null,
  }) {
    this.appUsersId = appUsersId;
    this.name = name;
    this.email = email;
    this.role = role;
    this.phone = phone;
    this.isActive = isActive;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.dataConsentAt = dataConsentAt;
    this.branchesId = branchesId;
    this.#passwordHash = passwordHash ?? null;
  }

  /** Hanya dipanggil oleh service yang memang memverifikasi password. */
  get passwordHash() {
    return this.#passwordHash;
  }

  isAdmin() {
    return this.role === ROLES.ADMIN;
  }

  isStaff() {
    return this.role === ROLES.STAFF;
  }

  isApprover() {
    return this.role === ROLES.APPROVER;
  }

  isCreditAdmin() {
    return this.role === ROLES.CREDIT_ADMIN;
  }

  isNasabah() {
    return this.role === ROLES.NASABAH;
  }

  /** STAFF, APPROVER, CREDIT_ADMIN: hanya melihat pengajuan cabangnya (35 §6). */
  isBranchOfficer() {
    return BRANCH_OFFICER_ROLES.includes(this.role);
  }

  /**
   * Petugas internal, termasuk ADMIN: tampilan petugas (skor lengkap, objek
   * internal, kontak developer). Bukan soal cabang -- itu canSeeAllApplications.
   */
  isOfficer() {
    return OFFICER_ROLES.includes(this.role);
  }

  /** Sudah memberi persetujuan berbagi data wondr (C1). */
  hasDataConsent() {
    return Boolean(this.dataConsentAt);
  }

  /**
   * Bisa melihat pengajuan semua cabang. Hanya ADMIN: petugas cabang dibatasi
   * cabangnya (Application.assertVisibleTo), nasabah miliknya sendiri.
   */
  canSeeAllApplications() {
    return this.isAdmin();
  }

  /**
   * Email dinormalkan ke huruf kecil sebelum disimpan maupun dicari.
   *
   * Tanpa ini, "Andi@example.com" dan "andi@example.com" lolos
   * uq_gry_app_users_email sebagai dua akun berbeda, lalu pengguna bingung
   * kenapa login gagal padahal baru saja mendaftar.
   */
  static normalizeEmail(email) {
    return String(email).trim().toLowerCase();
  }

  toJSON() {
    return {
      appUsersId: this.appUsersId,
      name: this.name,
      email: this.email,
      role: this.role,
      phone: this.phone,
      isActive: this.isActive,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}

export default User;
