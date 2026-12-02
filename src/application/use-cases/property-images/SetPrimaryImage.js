'use strict';

const { NotFoundError } = require('../../../domain/errors');

class SetPrimaryImage {
  /**
   * @param {{
   *   propertyImages: import('../../../domain/repositories').PropertyImageRepository,
   *   unitOfWork: import('../../ports').UnitOfWork
   * }} deps
   */
  constructor({ propertyImages, unitOfWork }) {
    this.propertyImages = propertyImages;
    this.unitOfWork = unitOfWork;
  }

  async execute({ propertiesId, imageId }) {
    const image = await this.propertyImages.findById(imageId);
    if (!image || Number(image.propertiesId) !== Number(propertiesId)) {
      throw new NotFoundError('Foto properti tidak ditemukan.');
    }

    return this.unitOfWork.run(async (tx) => {
      await this.propertyImages.clearPrimary(propertiesId, tx);
      return this.propertyImages.setPrimary(imageId, tx);
    });
  }
}

module.exports = SetPrimaryImage;
