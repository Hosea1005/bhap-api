'use strict';

const { NotFoundError } = require('../../../domain/errors');

class UpdateMyProfile {
  /**
   * @param {{
   *   users: import('../../../domain/repositories').UserRepository
   * }} deps
   */
  constructor({ users }) {
    this.users = users;
  }

  /**
   * Hanya name dan phone. Email adalah kunci login dan peran adalah batas
   * keamanan, jadi keduanya tidak disediakan di sini.
   *
   * Field lain yang ikut terkirim diabaikan, bukan ditolak: klien lama yang
   * masih mengirim field usang tetap jalan.
   */
  async execute({ appUsersId, name, phone }) {
    const updated = await this.users.updateProfile(appUsersId, { name, phone });
    if (!updated) throw new NotFoundError('Pengguna tidak ditemukan.');
    return updated;
  }
}

module.exports = UpdateMyProfile;
