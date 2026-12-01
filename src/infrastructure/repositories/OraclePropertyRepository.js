'use strict';

const BaseRepository = require('../database/BaseRepository');
const {
  toCamel, toBoolean, fromBoolean, outNumber, paginationClause, paginationBinds,
} = require('../database/mapper');
const { PropertyRepository, PropertyImageRepository } = require('../../domain/ports');
const { PROPERTY_STATUS } = require('../../domain/constants');

/**
 * Properti dan fotonya.
 *
 * Kolom yang ada di 01-ddl.sql: developers_id, name, price, address, city,
 * province, description (CLOB), status. TIDAK ADA bedrooms, bathrooms,
 * land_area, maupun building_area -- kalau nanti dibutuhkan, tambahkan dulu di
 * DDL, jangan dikarang di lapisan ini.
 */

// Daftar sengaja tidak mengambil description. CLOB-nya hanya dibutuhkan di
// halaman detail; mengirim 20 CLOB per halaman membuat response berlipat
// tanpa ada yang membacanya di tampilan kartu.
const LIST_COLUMNS = `
  p.properties_id, p.developers_id, p.name, p.price, p.city, p.province,
  p.status, p.created_at, p.updated_at,
  d.name AS developer_name,
  (SELECT i.url FROM gry_property_images i
    WHERE i.properties_id = p.properties_id AND i.is_primary = 1
      AND ROWNUM = 1) AS primary_image_url`;

function toProperty(row) {
  return toCamel(row);
}

function toImage(row) {
  const r = toCamel(row);
  return { ...r, isPrimary: toBoolean(r.isPrimary) };
}

class OraclePropertyRepository extends PropertyRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT properties_id, developers_id, name, price, address, city, province,
              status, created_at, updated_at
         FROM gry_properties WHERE properties_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toProperty);
  }

  /** Halaman detail: satu request cukup, termasuk description dan developer. */
  async findDetailById(id) {
    const result = await this.#db.read(
      `SELECT p.properties_id, p.developers_id, p.name, p.price, p.address,
              p.city, p.province, p.description, p.status,
              p.created_at, p.updated_at,
              d.name AS developer_name, d.contact_person AS developer_contact_person,
              d.phone AS developer_phone
         FROM gry_properties p
         JOIN gry_developers d ON d.developers_id = p.developers_id
        WHERE p.properties_id = :id`,
      { id }
    );

    const row = result.rows?.[0];
    if (!row) return null;

    const r = toCamel(row);
    return {
      propertiesId: r.propertiesId,
      name: r.name,
      price: r.price,
      address: r.address,
      city: r.city,
      province: r.province,
      description: r.description,
      status: r.status,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      developer: {
        developersId: r.developersId,
        name: r.developerName,
        contactPerson: r.developerContactPerson,
        phone: r.developerPhone,
      },
    };
  }

  /**
   * @param {object} filter
   * @param {string} [filter.status] 'ALL' untuk melewati penyaringan
   */
  async search(filter, page) {
    const { where, binds } = buildPropertyFilter(filter);
    const clause = where.join(' AND ');

    const total = await this.#db.read(
      `SELECT COUNT(*) AS total FROM gry_properties p WHERE ${clause}`,
      binds
    );

    const rows = await this.#db.read(
      `SELECT ${LIST_COLUMNS}
         FROM gry_properties p
         JOIN gry_developers d ON d.developers_id = p.developers_id
        WHERE ${clause}
        ORDER BY p.created_at DESC, p.properties_id DESC
        ${paginationClause()}`,
      { ...binds, ...paginationBinds(page) }
    );

    return {
      items: BaseRepository.all(rows, toProperty),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  async create(data, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_properties
         (developers_id, name, price, address, city, province, description, status)
       VALUES
         (:developersId, :name, :price, :address, :city, :province, :description,
          COALESCE(:status, 'AVAILABLE'))
       RETURNING properties_id INTO :id`,
      {
        developersId: data.developersId,
        name: data.name,
        price: data.price,
        address: data.address ?? null,
        city: data.city,
        province: data.province,
        description: data.description ?? null,
        status: data.status ?? null,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async update(id, patch, tx) {
    await this.#db.write(
      `UPDATE gry_properties
          SET name = COALESCE(:name, name),
              price = COALESCE(:price, price),
              address = COALESCE(:address, address),
              city = COALESCE(:city, city),
              province = COALESCE(:province, province),
              description = COALESCE(:description, description),
              developers_id = COALESCE(:developersId, developers_id),
              updated_at = SYSTIMESTAMP
        WHERE properties_id = :id`,
      {
        id,
        name: patch.name ?? null,
        price: patch.price ?? null,
        address: patch.address ?? null,
        city: patch.city ?? null,
        province: patch.province ?? null,
        description: patch.description ?? null,
        developersId: patch.developersId ?? null,
      },
      tx
    );
    return this.findById(id, tx);
  }

  async setStatus(id, status, tx) {
    await this.#db.write(
      `UPDATE gry_properties
          SET status = :status, updated_at = SYSTIMESTAMP
        WHERE properties_id = :id`,
      { id, status },
      tx
    );
    return this.findById(id, tx);
  }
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

  async remove(imageId, tx) {
    await this.#db.write(
      `DELETE FROM gry_property_images WHERE property_images_id = :imageId`,
      { imageId },
      tx
    );
  }
}

function buildPropertyFilter({ city, province, minPrice, maxPrice, status, developersId, q }) {
  const where = ['1 = 1'];
  const binds = {};

  // Rumah yang sudah terjual tidak boleh muncul di pencarian nasabah, jadi
  // default-nya hanya AVAILABLE. ADMIN memakai status=ALL.
  if (status !== 'ALL') {
    where.push('p.status = :status');
    binds.status = status ?? PROPERTY_STATUS.AVAILABLE;
  }
  if (city) {
    where.push('UPPER(p.city) = :city');
    binds.city = String(city).toUpperCase();
  }
  if (province) {
    where.push('UPPER(p.province) = :province');
    binds.province = String(province).toUpperCase();
  }
  if (minPrice !== undefined && minPrice !== null) {
    where.push('p.price >= :minPrice');
    binds.minPrice = minPrice;
  }
  if (maxPrice !== undefined && maxPrice !== null) {
    where.push('p.price <= :maxPrice');
    binds.maxPrice = maxPrice;
  }
  if (developersId) {
    where.push('p.developers_id = :developersId');
    binds.developersId = developersId;
  }
  if (q) {
    where.push('UPPER(p.name) LIKE :q');
    binds.q = `%${String(q).toUpperCase()}%`;
  }

  return { where, binds };
}

module.exports = { OraclePropertyRepository, OraclePropertyImageRepository };
