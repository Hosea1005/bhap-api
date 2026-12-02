'use strict';

const { NotFoundError } = require('../../../domain/errors');

class AddPropertyImage {
  /**
   * @param {{
   *   properties: import('../../../domain/repositories').PropertyRepository,
   *   propertyImages: import('../../../domain/repositories').PropertyImageRepository,
   *   fileStorage: import('../../ports').FileStorage,
   *   unitOfWork: import('../../ports').UnitOfWork
   * }} deps
   */
  constructor({ properties, propertyImages, fileStorage, unitOfWork }) {
    this.properties = properties;
    this.propertyImages = propertyImages;
    this.fileStorage = fileStorage;
    this.unitOfWork = unitOfWork;
  }

  async execute({ propertiesId, file, isPrimary = false, sortOrder = 0 }) {
    const property = await this.properties.findById(propertiesId);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');

    const saved = await this.fileStorage.save(file.buffer, {
      prefix: `property-${propertiesId}`,
      extension: file.extension,
    });

    return this.unitOfWork.run(async (tx) => {
      // Menurunkan foto utama lama HARUS lebih dulu. gry_uq_property_primary
      // hanya mengizinkan satu is_primary = 1 per properti, jadi menaikkan
      // yang baru duluan ditolak Oracle dengan ORA-00001.
      if (isPrimary) {
        await this.propertyImages.clearPrimary(propertiesId, tx);
      }
      return this.propertyImages.create(
        { propertiesId, url: saved.storageKey, isPrimary, sortOrder },
        tx
      );
    });
  }
}

module.exports = AddPropertyImage;
