'use strict';

class ListDevelopers {
  /**
   * @param {{
   *   developers: import('../../../domain/repositories').DeveloperRepository
   * }} deps
   */
  constructor({ developers }) { this.developers = developers; }
  async execute({ page }) { return this.developers.list(page); }
}

module.exports = ListDevelopers;
