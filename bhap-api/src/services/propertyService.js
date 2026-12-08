import { NotFoundError, BusinessRuleError } from '../errors/index.js';
import { PROPERTY_STATUS, ADMIN_ONLY_PROPERTY_STATUSES } from '../constants.js';

class PropertyService {
  /**
   * @param {{
   *   properties: import('../repositories/propertyRepository.js').default,
   *   propertyImages: import('../repositories/propertyImageRepository.js').default,
   *   developers: import('../repositories/developerRepository.js').default,
   *   fileStorage: import('../integrations/storage/FileStorage.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default
   * }} deps
   */
  constructor({ properties, propertyImages, developers, fileStorage, unitOfWork }) {
    this.properties = properties;
    this.propertyImages = propertyImages;
    this.developers = developers;
    this.fileStorage = fileStorage;
    this.unitOfWork = unitOfWork;
  }

  async searchProperties({ page, actor, ...filter }) {
    // Selain ADMIN, filter ini diabaikan (bukan ditolak) sehingga hasilnya
    // kembali ke default AVAILABLE.
    if (!actor?.isAdmin() && ADMIN_ONLY_PROPERTY_STATUSES.includes(filter.status)) {
      delete filter.status;
    }
    return this.properties.search(filter, page);
  }

  async getPropertyDetail({ id }) {
    const detail = await this.properties.findDetailById(id);
    if (!detail) throw new NotFoundError('Properti tidak ditemukan.');

    // Satu request cukup untuk merender halaman detail.
    const images = await this.propertyImages.listByProperty(id);
    return { ...detail, images };
  }

  async createProperty(data) {
    const developer = await this.developers.findById(data.developersId);
    if (!developer) {
      // Diperiksa lebih awal supaya pesannya menyebut developer, bukan
      // ORA-02291 yang diterjemahkan menjadi pesan umum.
      throw new NotFoundError('Developer tidak ditemukan.');
    }
    return this.properties.create(data);
  }

  async updateProperty({ id, ...patch }) {
    const found = await this.properties.findById(id);
    if (!found) throw new NotFoundError('Properti tidak ditemukan.');
    return this.properties.update(id, patch);
  }

  async setPropertyStatus({ id, status }) {
    const found = await this.properties.findById(id);
    if (!found) throw new NotFoundError('Properti tidak ditemukan.');

    // Menonaktifkan properti sama efeknya dengan menghapusnya dari showcase,
    // jadi penjagaannya sama.
    if (status === PROPERTY_STATUS.INACTIVE) {
      const { activeApplications } = await this.properties.findUsage(id);
      if (activeApplications > 0) {
        throw new BusinessRuleError(
          'Properti masih terkait pengajuan KPR aktif, jadi tidak bisa dinonaktifkan.',
          { activeApplications }
        );
      }
    }

    return this.properties.setStatus(id, status);
  }

  /**
 * Menghapus properti tanpa merusak riwayat. Tiga kemungkinan:
 *
 *   - masih ada pengajuan aktif      -> ditolak
 *   - pernah diajukan / disimulasikan -> tidak dihapus, dijadikan INACTIVE
 *   - belum pernah dipakai           -> baris dan fotonya benar-benar dihapus
 */
  async deleteProperty({ id }) {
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

export default PropertyService;
