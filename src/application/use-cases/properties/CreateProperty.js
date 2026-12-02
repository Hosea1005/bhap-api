'use strict';

const { NotFoundError } = require('../../../domain/errors');

class CreateProperty {
  /**
   * @param {{
   *   properties: import('../../../domain/repositories').PropertyRepository,
   *   developers: import('../../../domain/repositories').DeveloperRepository
   * }} deps
   */
  constructor({ properties, developers }) {
    this.properties = properties;
    this.developers = developers;
  }

  async execute(data) {
    const developer = await this.developers.findById(data.developersId);
    if (!developer) {
      // Diperiksa lebih awal supaya pesannya menyebut developer, bukan
      // ORA-02291 yang diterjemahkan menjadi pesan umum.
      throw new NotFoundError('Developer tidak ditemukan.');
    }
    return this.properties.create(data);
  }
}

module.exports = CreateProperty;
