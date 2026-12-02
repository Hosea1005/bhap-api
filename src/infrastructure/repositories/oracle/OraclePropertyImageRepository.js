'use strict';

const BaseRepository = require('../../database/oracle/BaseRepository');
const {
  toCamel,
  toBoolean,
  fromBoolean,
  outNumber,
} = require('../../database/oracle/mapper');
const { PropertyImageRepository } = require('../../../domain/repositories');

function toImage(row) {
  const r = toCamel(row);
  return { ...r, isPrimary: toBoolean(r.isPrimary) };
}

class OraclePropertyImageRepository extends PropertyImageRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT property_images_id, properties_id, url, is_primary, sort_order
         FROM gry_property_images WHERE property_images_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toImage);
  }

  async listByProperty(propertiesId) {
    const result = await this.#db.read(
      `SELECT property_images_id, properties_id, url, is_primary, sort_order
         FROM gry_property_images
        WHERE properties_id = :propertiesId
        ORDER BY is_primary DESC, sort_order ASC, property_images_id ASC`,
      { propertiesId }
    );
    return BaseRepository.all(result, toImage);
  }

  async create({ propertiesId, url, isPrimary = false, sortOrder = 0 }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
       VALUES (:propertiesId, :url, :isPrimary, :sortOrder)
       RETURNING property_images_id INTO :id`,
      {
        propertiesId,
        url,
        isPrimary: fromBoolean(isPrimary),
        sortOrder,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  /**
   * Menurunkan foto utama yang lama.
   *
   * Harus dijalankan SEBELUM setPrimary dan di dalam transaksi yang sama.
   * gry_uq_property_primary hanya mengizinkan satu is_primary = 1 per properti,
   * jadi menaikkan yang baru lebih dulu akan ditolak Oracle dengan ORA-00001.
   */
  async clearPrimary(propertiesId, tx) {
    await this.#db.write(
      `UPDATE gry_property_images
          SET is_primary = 0
        WHERE properties_id = :propertiesId AND is_primary = 1`,
      { propertiesId },
      tx
    );
  }

  async setPrimary(imageId, tx) {
    await this.#db.write(
      `UPDATE gry_property_images SET is_primary = 1 WHERE property_images_id = :imageId`,
      { imageId },
      tx
    );
    return this.findById(imageId, tx);
  }

  async removeByProperty(propertiesId, tx) {
    await this.#db.write(
      'DELETE FROM gry_property_images WHERE properties_id = :propertiesId',
      { propertiesId },
      tx
    );
  }

  async remove(imageId, tx) {
    await this.#db.write(
      `DELETE FROM gry_property_images WHERE property_images_id = :imageId`,
      { imageId },
      tx
    );
  }
}

module.exports = OraclePropertyImageRepository;
