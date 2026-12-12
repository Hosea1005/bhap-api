import BaseRepository from '../database/BaseRepository.js';
import { plain, toBoolean, fromBoolean } from '../database/mapper.js';
import { PropertyImage } from '../database/models/index.js';

const ATTRIBUTES = ['propertyImagesId', 'propertiesId', 'url', 'isPrimary', 'sortOrder'];

function toImage(row) {
  const r = plain(row);
  return { ...r, isPrimary: toBoolean(r.isPrimary) };
}

class PropertyImageRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const row = await this.#db.run(() =>
      PropertyImage.findByPk(id, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toImage(row) : null;
  }

  async listByProperty(propertiesId) {
    const rows = await this.#db.run(() =>
      PropertyImage.findAll({
        attributes: ATTRIBUTES,
        where: { propertiesId },
        order: [['isPrimary', 'DESC'], ['sortOrder', 'ASC'], ['propertyImagesId', 'ASC']],
        raw: true,
      })
    );
    return rows.map(toImage);
  }

  async create({ propertiesId, url, isPrimary = false, sortOrder = 0 }, tx) {
    const created = await this.#db.run(() =>
      PropertyImage.create(
        { propertiesId, url, isPrimary: fromBoolean(isPrimary), sortOrder },
        BaseRepository.options(tx)
      )
    );
    return this.findById(created.propertyImagesId, tx);
  }

  /**
   * Menurunkan foto utama yang lama.
   *
   * Harus dijalankan SEBELUM setPrimary dan di dalam transaksi yang sama.
   * gry_uq_property_primary hanya mengizinkan satu is_primary = 1 per properti,
   * jadi menaikkan yang baru lebih dulu akan ditolak Oracle dengan ORA-00001.
   */
  async clearPrimary(propertiesId, tx) {
    await this.#db.run(() =>
      PropertyImage.update(
        { isPrimary: 0 },
        { where: { propertiesId, isPrimary: 1 }, ...BaseRepository.options(tx) }
      )
    );
  }

  async setPrimary(imageId, tx) {
    await this.#db.run(() =>
      PropertyImage.update(
        { isPrimary: 1 },
        { where: { propertyImagesId: imageId }, ...BaseRepository.options(tx) }
      )
    );
    return this.findById(imageId, tx);
  }

  async removeByProperty(propertiesId, tx) {
    await this.#db.run(() =>
      PropertyImage.destroy({ where: { propertiesId }, ...BaseRepository.options(tx) })
    );
  }

  async remove(imageId, tx) {
    await this.#db.run(() =>
      PropertyImage.destroy({ where: { propertyImagesId: imageId }, ...BaseRepository.options(tx) })
    );
  }
}

export default PropertyImageRepository;
