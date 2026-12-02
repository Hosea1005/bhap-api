'use strict';

const { NotFoundError } = require('../../../domain/errors');

class GetCurrentUser {
  /**
   * @param {{
   *   users: import('../../../domain/repositories').UserRepository
   * }} deps
   */
  constructor({ users }) {
    this.users = users;
  }

  async execute({ appUsersId }) {
    const user = await this.users.findById(appUsersId);
    if (!user) throw new NotFoundError('Pengguna tidak ditemukan.');
    return user;
  }
}

module.exports = GetCurrentUser;
