'use strict';

const { NotFoundError } = require('../../../domain/errors');

class UpdateProperty {
  /**
   * @param {{
   *   properties: import('../../../domain/repositories').PropertyRepository
   * }} deps
   */
  constructor({ properties }) { this.properties = properties; }
  async execute({ id, ...patch }) {
    const found = await this.properties.findById(id);
    if (!found) throw new NotFoundError('Properti tidak ditemukan.');
    return this.properties.update(id, patch);
  }
}

module.exports = UpdateProperty;
