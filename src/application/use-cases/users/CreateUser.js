'use strict';

const User = require('../../../domain/entities/User');
const { ConflictError } = require('../../../domain/errors');

/**
 * Akun yang dibuat ADMIN, termasuk STAFF dan ADMIN lain. Berbeda dari
 * pendaftaran mandiri, di sini peran memang diterima dari input -- route-nya
 * hanya terbuka untuk ADMIN.
 */
class CreateUser {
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

  async execute({ name, email, password, phone, role }) {
    const normalized = User.normalizeEmail(email);

    if (await this.users.findByEmail(normalized)) {
      throw new ConflictError('DUPLICATE', 'Email tersebut sudah terdaftar.');
    }

    const passwordHash = await this.passwordHasher.hash(password);
    return this.users.create({ name, email: normalized, passwordHash, role, phone });
  }
}

module.exports = CreateUser;
