'use strict';

const { NotFoundError } = require('../../../domain/errors');

class GetDeveloper {
  /**
   * @param {{
   *   developers: import('../../../domain/repositories').DeveloperRepository
   * }} deps
   */
  constructor({ developers }) { this.developers = developers; }
  async execute({ id }) {
    const found = await this.developers.findById(id);
    if (!found) throw new NotFoundError('Developer tidak ditemukan.');
    return found;
  }
}

module.exports = GetDeveloper;
