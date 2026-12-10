import { NotFoundError } from '../errors/index.js';

class PropertyImageService {
  /**
   * @param {{
   *   properties: import('../repositories/propertyRepository.js').default,
   *   propertyImages: import('../repositories/propertyImageRepository.js').default,
   *   fileStorage: import('../integrations/storage/FileStorage.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default
   * }} deps
   */
  constructor({ properties, propertyImages, fileStorage, unitOfWork }) {
    this.properties = properties;
    this.propertyImages = propertyImages;
    this.fileStorage = fileStorage;
    this.unitOfWork = unitOfWork;
  }

  async listPropertyImages({ propertiesId }) {
    const property = await this.properties.findById(propertiesId);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');
    return this.propertyImages.listByProperty(propertiesId);
  }

  async addPropertyImage({ propertiesId, file, isPrimary = false, sortOrder }) {
    const property = await this.properties.findById(propertiesId);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');

    // Foto pertama otomatis menjadi foto utama, dan tanpa displayOrder foto
    // baru diletakkan di urutan terakhir.
    const existing = await this.propertyImages.listByProperty(propertiesId);
    if (existing.length === 0) isPrimary = true;
    if (sortOrder === undefined) {
      sortOrder = existing.reduce((max, image) => Math.max(max, Number(image.sortOrder ?? 0)), 0) + 1;
    }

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

  async setPrimaryImage({ propertiesId, imageId }) {
    const image = await this.propertyImages.findById(imageId);
    if (!image || Number(image.propertiesId) !== Number(propertiesId)) {
      throw new NotFoundError('Foto properti tidak ditemukan.');
    }

    return this.unitOfWork.run(async (tx) => {
      await this.propertyImages.clearPrimary(propertiesId, tx);
      return this.propertyImages.setPrimary(imageId, tx);
    });
  }

  async removePropertyImage({ propertiesId, imageId }) {
    const image = await this.propertyImages.findById(imageId);
    if (!image || Number(image.propertiesId) !== Number(propertiesId)) {
      throw new NotFoundError('Foto properti tidak ditemukan.');
    }

    // F9: foto utama boleh dihapus; foto berikutnya (urutan teratas) otomatis
    // naik menjadi utama supaya properti tidak kehilangan primaryImageUrl.
    const promoted = image.isPrimary
      ? (await this.propertyImages.listByProperty(propertiesId)).find(
          (other) => Number(other.propertyImagesId) !== Number(imageId)
        )
      : null;

    await this.unitOfWork.run(async (tx) => {
      await this.propertyImages.remove(imageId, tx);
      if (promoted) await this.propertyImages.setPrimary(promoted.propertyImagesId, tx);
    });

    // Berkas dihapus SESUDAH transaksi berhasil. Urutan sebaliknya akan
    // menghapus berkas lalu gagal commit, meninggalkan baris yang menunjuk ke
    // berkas yang sudah tidak ada.
    await this.fileStorage.remove(image.url);
  }

  /**
 * Berkas foto listing. Publik, karena showcase bisa dibuka tanpa login.
 *
 * Hanya berkas yang tercatat sebagai foto properti yang bisa keluar lewat sini,
 * sehingga dokumen nasabah di folder penyimpanan yang sama tidak terjangkau.
 */
  async getPropertyImageFile({ propertiesId, imageId }) {
    const image = await this.propertyImages.findById(imageId);
    if (!image || Number(image.propertiesId) !== Number(propertiesId)) {
      throw new NotFoundError('Foto properti tidak ditemukan.');
    }

    const stream = await this.fileStorage.readStream(image.url);
    return { stream, storageKey: image.url };
  }
}

export default PropertyImageService;
