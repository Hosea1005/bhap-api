'use strict';

const { NotFoundError, BusinessRuleError } = require('../../../domain/errors');

class SetUserStatus {
  /**
   * @param {{
   *   users: import('../../../domain/repositories').UserRepository
   * }} deps
   */
  constructor({ users }) {
    this.users = users;
  }

  async execute({ actorId, targetId, isActive }) {
    // ADMIN tidak boleh menonaktifkan dirinya sendiri. Kalau hanya ada satu
    // ADMIN, sistem jadi tidak punya administrator dan hanya bisa diperbaiki
    // lewat SQL langsung ke database.
    if (Number(actorId) === Number(targetId) && !isActive) {
      throw new BusinessRuleError('Anda tidak bisa menonaktifkan akun Anda sendiri.');
    }

    const target = await this.users.findById(targetId);
    if (!target) throw new NotFoundError('Pengguna tidak ditemukan.');

    return this.users.setActive(targetId, isActive);
  }
}

module.exports = SetUserStatus;
