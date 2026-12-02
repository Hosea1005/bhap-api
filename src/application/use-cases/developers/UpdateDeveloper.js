'use strict';

const { NotFoundError } = require('../../../domain/errors');

class UpdateDeveloper {
  /**
   * @param {{
   *   developers: import('../../../domain/repositories').DeveloperRepository
   * }} deps
   */
  constructor({ developers }) { this.developers = developers; }
  async execute({ id, ...patch }) {
    const found = await this.developers.findById(id);
    if (!found) throw new NotFoundError('Developer tidak ditemukan.');
    return this.developers.update(id, patch);
  }
}

module.exports = UpdateDeveloper;
