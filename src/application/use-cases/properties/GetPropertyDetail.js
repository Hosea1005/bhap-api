'use strict';

const { NotFoundError } = require('../../../domain/errors');

class GetPropertyDetail {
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

  async execute({ id }) {
    const detail = await this.properties.findDetailById(id);
    if (!detail) throw new NotFoundError('Properti tidak ditemukan.');

    // Satu request cukup untuk merender halaman detail.
    const images = await this.propertyImages.listByProperty(id);
    return { ...detail, images };
  }
}

module.exports = GetPropertyDetail;
