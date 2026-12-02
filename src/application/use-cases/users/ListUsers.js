'use strict';

class ListUsers {
  /**
   * @param {{
   *   users: import('../../../domain/repositories').UserRepository
   * }} deps
   */
  constructor({ users }) {
    this.users = users;
  }

  async execute({ role, isActive, q, page }) {
    return this.users.search({ role, isActive, q }, page);
  }
}

module.exports = ListUsers;
