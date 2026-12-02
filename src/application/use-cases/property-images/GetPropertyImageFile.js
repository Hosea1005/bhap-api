'use strict';

const { NotFoundError } = require('../../../domain/errors');

/**
 * Berkas foto listing. Publik, karena showcase bisa dibuka tanpa login.
 *
 * Hanya berkas yang tercatat sebagai foto properti yang bisa keluar lewat sini,
 * sehingga dokumen nasabah di folder penyimpanan yang sama tidak terjangkau.
 */
class GetPropertyImageFile {
  /**
   * @param {{
   *   propertyImages: import('../../../domain/repositories').PropertyImageRepository,
   *   fileStorage: import('../../ports').FileStorage
   * }} deps
   */
  constructor({ propertyImages, fileStorage }) {
    this.propertyImages = propertyImages;
    this.fileStorage = fileStorage;
  }

  async execute({ propertiesId, imageId }) {
    const image = await this.propertyImages.findById(imageId);
    if (!image || Number(image.propertiesId) !== Number(propertiesId)) {
      throw new NotFoundError('Foto properti tidak ditemukan.');
    }

    const stream = await this.fileStorage.readStream(image.url);
    return { stream, storageKey: image.url };
  }
}

module.exports = GetPropertyImageFile;
