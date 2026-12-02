'use strict';

class CreateDeveloper {
  /**
   * @param {{
   *   developers: import('../../../domain/repositories').DeveloperRepository
   * }} deps
   */
  constructor({ developers }) { this.developers = developers; }
  async execute(data) { return this.developers.create(data); }
}

module.exports = CreateDeveloper;
