'use strict';

const { NotFoundError, ValidationError } = require('../../../domain/errors');

class ChangePassword {
  /**
   * @param {{
   *   users: import('../../../domain/repositories').UserRepository,
   *   passwordHasher: import('../../ports').PasswordHasher
   * }} deps
   */
  constructor({ users, passwordHasher }) {
    this.users = users;
    this.passwordHasher = passwordHasher;
  }

  async execute({ appUsersId, currentPassword, newPassword }) {
    const user = await this.users.findById(appUsersId);
    if (!user) throw new NotFoundError('Pengguna tidak ditemukan.');

    // findById sengaja tidak membawa password_hash supaya hash tidak beredar
    // di jalur baca biasa. Di sini hash memang dibutuhkan, jadi barisnya
    // dibaca sekali lagi lewat findByEmail yang memang membawanya.
    const withHash = await this.users.findByEmail(user.email);

    // Password lama tetap wajib meski pemanggil sudah memegang token yang sah:
    // token yang dicuri tidak boleh cukup untuk mengambil alih akun secara
    // permanen.
    const matches = await this.passwordHasher.compare(currentPassword, withHash?.passwordHash);
    if (!matches) {
      throw new ValidationError('Password lama tidak cocok.', [
        { field: 'currentPassword', issue: 'mismatch' },
      ]);
    }

    const passwordHash = await this.passwordHasher.hash(newPassword);
    await this.users.updatePassword(appUsersId, passwordHash);
  }
}

module.exports = ChangePassword;
