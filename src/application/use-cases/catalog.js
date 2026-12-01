'use strict';

const { NotFoundError, BusinessRuleError } = require('../../domain/errors');

/**
 * Use case data master: developer, produk bunga, properti, dan foto properti.
 * Alurnya pendek-pendek, jadi disatukan dalam satu berkas alih-alih tersebar
 * menjadi belasan berkas berisi satu metode.
 */

// ---------------------------------------------------------------- developers

class ListDevelopers {
  /**
   * @param {{
   *   developers: import('../../domain/ports').DeveloperRepository
   * }} deps
   */
  constructor({ developers }) { this.developers = developers; }
  async execute({ page }) { return this.developers.list(page); }
}

class GetDeveloper {
  /**
   * @param {{
   *   developers: import('../../domain/ports').DeveloperRepository
   * }} deps
   */
  constructor({ developers }) { this.developers = developers; }
  async execute({ id }) {
    const found = await this.developers.findById(id);
    if (!found) throw new NotFoundError('Developer tidak ditemukan.');
    return found;
  }
}

class CreateDeveloper {
  /**
   * @param {{
   *   developers: import('../../domain/ports').DeveloperRepository
   * }} deps
   */
  constructor({ developers }) { this.developers = developers; }
  async execute(data) { return this.developers.create(data); }
}

class UpdateDeveloper {
  /**
   * @param {{
   *   developers: import('../../domain/ports').DeveloperRepository
   * }} deps
   */
  constructor({ developers }) { this.developers = developers; }
  async execute({ id, ...patch }) {
    const found = await this.developers.findById(id);
    if (!found) throw new NotFoundError('Developer tidak ditemukan.');
    return this.developers.update(id, patch);
  }
}

// --------------------------------------------------------------------- rates

class ListRates {
  /**
   * @param {{
   *   rates: import('../../domain/ports').RateRepository
   * }} deps
   */
  constructor({ rates }) { this.rates = rates; }
  async execute({ includeInactive, page }) {
    return this.rates.list({ includeInactive }, page);
  }
}

class GetRate {
  /**
   * @param {{
   *   rates: import('../../domain/ports').RateRepository
   * }} deps
   */
  constructor({ rates }) { this.rates = rates; }
  async execute({ id }) {
    const found = await this.rates.findById(id);
    if (!found) throw new NotFoundError('Produk bunga tidak ditemukan.');
    return found;
  }
}

class CreateRate {
  /**
   * @param {{
   *   rates: import('../../domain/ports').RateRepository
   * }} deps
   */
  constructor({ rates }) { this.rates = rates; }
  async execute(data) {
    assertTenorRange(data.minTenorMonths, data.maxTenorMonths);
    return this.rates.create(data);
  }
}

class UpdateRate {
  /**
   * @param {{
   *   rates: import('../../domain/ports').RateRepository
   * }} deps
   */
  constructor({ rates }) { this.rates = rates; }
  async execute({ id, ...patch }) {
    const current = await this.rates.findById(id);
    if (!current) throw new NotFoundError('Produk bunga tidak ditemukan.');

    // Diperiksa terhadap nilai gabungan, bukan hanya yang dikirim: PATCH yang
    // hanya mengubah min_tenor tetap bisa membuatnya melewati max_tenor lama.
    assertTenorRange(
      patch.minTenorMonths ?? current.minTenorMonths,
      patch.maxTenorMonths ?? current.maxTenorMonths
    );

    // Mengubah interestRate di sini tidak menyentuh pengajuan yang berjalan:
    // nilainya sudah dibekukan di interest_rate_snapshot.
    return this.rates.update(id, patch);
  }
}

function assertTenorRange(min, max) {
  if (Number(max) < Number(min)) {
    throw new BusinessRuleError(
      'Tenor maksimum tidak boleh lebih kecil dari tenor minimum.',
      { minTenorMonths: min, maxTenorMonths: max }
    );
  }
}

// ---------------------------------------------------------------- properties

class SearchProperties {
  /**
   * @param {{
   *   properties: import('../../domain/ports').PropertyRepository
   * }} deps
   */
  constructor({ properties }) { this.properties = properties; }
  async execute({ page, ...filter }) { return this.properties.search(filter, page); }
}

class GetPropertyDetail {
  /**
   * @param {{
   *   properties: import('../../domain/ports').PropertyRepository,
   *   propertyImages: import('../../domain/ports').PropertyImageRepository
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

class CreateProperty {
  /**
   * @param {{
   *   properties: import('../../domain/ports').PropertyRepository,
   *   developers: import('../../domain/ports').DeveloperRepository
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

class UpdateProperty {
  /**
   * @param {{
   *   properties: import('../../domain/ports').PropertyRepository
   * }} deps
   */
  constructor({ properties }) { this.properties = properties; }
  async execute({ id, ...patch }) {
    const found = await this.properties.findById(id);
    if (!found) throw new NotFoundError('Properti tidak ditemukan.');
    return this.properties.update(id, patch);
  }
}

class SetPropertyStatus {
  /**
   * @param {{
   *   properties: import('../../domain/ports').PropertyRepository
   * }} deps
   */
  constructor({ properties }) { this.properties = properties; }
  async execute({ id, status }) {
    const found = await this.properties.findById(id);
    if (!found) throw new NotFoundError('Properti tidak ditemukan.');
    return this.properties.setStatus(id, status);
  }
}

// ----------------------------------------------------------- property images

class ListPropertyImages {
  /**
   * @param {{
   *   properties: import('../../domain/ports').PropertyRepository,
   *   propertyImages: import('../../domain/ports').PropertyImageRepository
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

class AddPropertyImage {
  /**
   * @param {{
   *   properties: import('../../domain/ports').PropertyRepository,
   *   propertyImages: import('../../domain/ports').PropertyImageRepository,
   *   fileStorage: import('../../domain/ports').FileStorage,
   *   unitOfWork: import('../../domain/ports').UnitOfWork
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

class SetPrimaryImage {
  /**
   * @param {{
   *   propertyImages: import('../../domain/ports').PropertyImageRepository,
   *   unitOfWork: import('../../domain/ports').UnitOfWork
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

class RemovePropertyImage {
  /**
   * @param {{
   *   propertyImages: import('../../domain/ports').PropertyImageRepository,
   *   fileStorage: import('../../domain/ports').FileStorage,
   *   unitOfWork: import('../../domain/ports').UnitOfWork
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

module.exports = {
  ListDevelopers,
  GetDeveloper,
  CreateDeveloper,
  UpdateDeveloper,
  ListRates,
  GetRate,
  CreateRate,
  UpdateRate,
  SearchProperties,
  GetPropertyDetail,
  CreateProperty,
  UpdateProperty,
  SetPropertyStatus,
  ListPropertyImages,
  AddPropertyImage,
  SetPrimaryImage,
  RemovePropertyImage,
};
