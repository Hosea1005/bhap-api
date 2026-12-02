'use strict';

const { NotFoundError, BusinessRuleError } = require('../../../domain/errors');

class RemovePropertyImage {
  /**
   * @param {{
   *   propertyImages: import('../../../domain/repositories').PropertyImageRepository,
   *   fileStorage: import('../../ports').FileStorage,
   *   unitOfWork: import('../../ports').UnitOfWork
   * }} deps
   */
  constructor({ propertyImages, fileStorage, unitOfWork }) {
    this.propertyImages = propertyImages;
    this.fileStorage = fileStorage;
    this.unitOfWork = unitOfWork;
  }

  async execute({ propertiesId, imageId }) {
    const image = await this.propertyImages.findById(imageId);
    if (!image || Number(image.propertiesId) !== Number(propertiesId)) {
      throw new NotFoundError('Foto properti tidak ditemukan.');
    }

    // Foto utama tidak boleh dihapus begitu saja: properti akan kehilangan
    // primaryImageUrl dan tampil tanpa gambar di daftar. Pilihan yang diambil
    // adalah menolak, bukan diam-diam menaikkan foto lain -- supaya yang
    // menghapus tahu apa yang terjadi.
    if (image.isPrimary) {
      throw new BusinessRuleError(
        'Foto utama tidak bisa dihapus. Tetapkan foto lain sebagai utama lebih dulu.'
      );
    }

    await this.unitOfWork.run(async (tx) => {
      await this.propertyImages.remove(imageId, tx);
    });

    // Berkas dihapus SESUDAH transaksi berhasil. Urutan sebaliknya akan
    // menghapus berkas lalu gagal commit, meninggalkan baris yang menunjuk ke
    // berkas yang sudah tidak ada.
    await this.fileStorage.remove(image.url);
  }
}

module.exports = RemovePropertyImage;
