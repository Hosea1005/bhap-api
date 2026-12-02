'use strict';

const User = require('../../../domain/entities/User');
const { ConflictError } = require('../../../domain/errors');
const { ROLES } = require('../../../domain/constants');

class RegisterUser {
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

  async execute({ name, email, password, phone }) {
    const normalized = User.normalizeEmail(email);

    const existing = await this.users.findByEmail(normalized);
    if (existing) {
      throw new ConflictError('DUPLICATE', 'Email tersebut sudah terdaftar.');
    }

    const passwordHash = await this.passwordHasher.hash(password);

    // role tidak pernah diambil dari input. Pendaftaran mandiri selalu
    // menghasilkan NASABAH; STAFF dan ADMIN dibuat oleh ADMIN atau lewat seed.
    return this.users.create({
      name,
      email: normalized,
      passwordHash,
      role: ROLES.NASABAH,
      phone,
    });
  }
}

module.exports = RegisterUser;
