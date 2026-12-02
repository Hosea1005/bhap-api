'use strict';

const { NotFoundError, BusinessRuleError } = require('../../../domain/errors');
const { ROLES } = require('../../../domain/constants');

/**
 * Mengubah peran akun. Berlaku pada request berikutnya, karena middleware
 * autentikasi membaca peran dari database, bukan dari token.
 */
class ChangeUserRole {
  /**
   * @param {{
   *   users: import('../../../domain/repositories').UserRepository,
   *   applications: import('../../../domain/repositories').ApplicationRepository
   * }} deps
   */
  constructor({ users, applications }) {
    this.users = users;
    this.applications = applications;
  }

  async execute({ actorId, targetId, role }) {
    // Alasan yang sama dengan menonaktifkan diri sendiri: ADMIN terakhir yang
    // menurunkan perannya hanya bisa dipulihkan lewat SQL.
    if (Number(actorId) === Number(targetId)) {
      throw new BusinessRuleError('Anda tidak bisa mengubah peran akun Anda sendiri.');
    }

    const target = await this.users.findById(targetId);
    if (!target) throw new NotFoundError('Pengguna tidak ditemukan.');
    if (target.role === role) return target;

    // Pemohon yang menjadi STAFF bisa memutus pengajuannya sendiri, dan
    // gry_cek_validasi aturan 8 mensyaratkan pemohon tetap NASABAH.
    if (target.role === ROLES.NASABAH) {
      const { total } = await this.applications.search(
        { appUsersId: targetId },
        { page: 1, pageSize: 1 }
      );
      if (total > 0) {
        throw new BusinessRuleError(
          'Nasabah yang sudah punya pengajuan tidak bisa diubah perannya. Buat akun terpisah.',
          { applications: total }
        );
      }
    }

    return this.users.updateRole(targetId, role);
  }
}

module.exports = ChangeUserRole;
