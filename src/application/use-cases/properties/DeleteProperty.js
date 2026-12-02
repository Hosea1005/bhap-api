'use strict';

const { NotFoundError, BusinessRuleError } = require('../../../domain/errors');
const { PROPERTY_STATUS } = require('../../../domain/constants');

/**
 * Menghapus properti tanpa merusak riwayat. Tiga kemungkinan:
 *
 *   - masih ada pengajuan aktif      -> ditolak
 *   - pernah diajukan / disimulasikan -> tidak dihapus, dijadikan INACTIVE
 *   - belum pernah dipakai           -> baris dan fotonya benar-benar dihapus
 */
class DeleteProperty {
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

  async execute({ id }) {
    const property = await this.properties.findById(id);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');

    const images = await this.propertyImages.listByProperty(id);

    const result = await this.unitOfWork.run(async (tx) => {
      const usage = await this.properties.findUsage(id, tx);

      if (usage.activeApplications > 0) {
        throw new BusinessRuleError(
          'Properti masih terkait pengajuan KPR aktif, jadi tidak bisa dihapus.',
          { activeApplications: usage.activeApplications }
        );
      }

      if (usage.applications > 0 || usage.simulations > 0) {
        await this.properties.setStatus(id, PROPERTY_STATUS.INACTIVE, tx);
        return { propertiesId: id, deleted: false, status: PROPERTY_STATUS.INACTIVE };
      }

      await this.propertyImages.removeByProperty(id, tx);
      await this.properties.remove(id, tx);
      return { propertiesId: id, deleted: true, status: null };
    });

    if (result.deleted) {
      // Sesudah commit. Berkas yang gagal dihapus hanya menjadi sampah di disk;
      // datanya sudah benar, jadi request tidak digagalkan.
      await Promise.allSettled(images.map((image) => this.fileStorage.remove(image.url)));
    }

    return result;
  }
}

module.exports = DeleteProperty;
