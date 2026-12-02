'use strict';

const { NotFoundError } = require('../../../domain/errors');

class ListPropertyImages {
  /**
   * @param {{
   *   properties: import('../../../domain/repositories').PropertyRepository,
   *   propertyImages: import('../../../domain/repositories').PropertyImageRepository
   * }} deps
   */
  constructor({ properties, propertyImages }) {
    this.properties = properties;
    this.propertyImages = propertyImages;
  }
  async execute({ propertiesId }) {
    const property = await this.properties.findById(propertiesId);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');
    return this.propertyImages.listByProperty(propertiesId);
  }
}

module.exports = ListPropertyImages;
