import BaseRepository from '../database/BaseRepository.js';
import {
  toCamel,
  outNumber,
  inNumber,
  inClob,
  paginationClause,
  paginationBinds,
} from '../database/mapper.js';
import { PROPERTY_STATUS } from '../constants.js';

/**
 * Properti katalog (F1-F10). Kolom area, bedrooms, bathrooms, land_area,
 * building_area, type ditambahkan sql/12-handoff.sql.
 */

// Daftar sengaja tidak mengambil description: CLOB-nya hanya untuk detail.
const LIST_COLUMNS = `
  p.properties_id, p.developers_id, p.name, p.price, p.city, p.area, p.province,
  p.bedrooms, p.bathrooms, p.land_area, p.building_area, p.type, p.status,
  p.created_at, p.updated_at,
  d.name AS developer_name,
  (SELECT MIN(i.property_images_id) FROM gry_property_images i
    WHERE i.properties_id = p.properties_id AND i.is_primary = 1) AS primary_image_id`;

// Jumlah seluruh properti developer (contoh F4: bertambah walau INACTIVE).
const DEVELOPER_PROPERTY_COUNT = `
  (SELECT COUNT(*) FROM gry_properties x
    WHERE x.developers_id = d.developers_id)`;

const SORTS = Object.freeze({
  price: 'p.price ASC, p.properties_id ASC',
  '-price': 'p.price DESC, p.properties_id DESC',
  newest: 'p.created_at DESC, p.properties_id DESC',
});

function toListItem(row) {
  const r = toCamel(row);
  return {
    propertiesId: r.propertiesId,
    name: r.name,
    price: r.price,
    city: r.city,
    area: r.area ?? null,
    province: r.province,
    bedrooms: r.bedrooms ?? null,
    bathrooms: r.bathrooms ?? null,
    landArea: r.landArea ?? null,
    buildingArea: r.buildingArea ?? null,
    type: r.type,
    status: r.status,
    developersId: r.developersId,
    developerName: r.developerName,
    primaryImageId: r.primaryImageId ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

class PropertyRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${LIST_COLUMNS}, p.address
         FROM gry_properties p
         JOIN gry_developers d ON d.developers_id = p.developers_id
        WHERE p.properties_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, (row) => ({ ...toListItem(row), address: toCamel(row).address ?? null }));
  }

  /** F2: item daftar + description, address, developer{}. */
  async findDetailById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${LIST_COLUMNS}, p.address, p.description,
              d.phone AS developer_phone, d.email AS developer_email,
              ${DEVELOPER_PROPERTY_COUNT} AS developer_property_count
         FROM gry_properties p
         JOIN gry_developers d ON d.developers_id = p.developers_id
        WHERE p.properties_id = :id`,
      { id },
      tx
    );
    const row = result.rows?.[0];
    if (!row) return null;

    const r = toCamel(row);
    return {
      ...toListItem(row),
      description: r.description ?? null,
      address: r.address ?? null,
      developer: {
        developersId: r.developersId,
        name: r.developerName,
        propertyCount: Number(r.developerPropertyCount ?? 0),
        phone: r.developerPhone ?? null,
        email: r.developerEmail ?? null,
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
        ORDER BY ${SORTS[filter.sort] ?? SORTS.newest}
        ${paginationClause()}`,
      { ...binds, ...paginationBinds(page) }
    );

    return {
      items: BaseRepository.all(rows, toListItem),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  /** F10: kota yang punya properti tersedia, beserta jumlahnya. */
  async locations() {
    const result = await this.#db.read(
      `SELECT city, MIN(province) AS province, COUNT(*) AS property_count
         FROM gry_properties
        WHERE status = 'AVAILABLE' AND name NOT LIKE 'UJI%'
        GROUP BY city
        ORDER BY property_count DESC, city ASC`
    );
    return BaseRepository.all(result, (row) => {
      const r = toCamel(row);
      return { city: r.city, province: r.province, propertyCount: Number(r.propertyCount) };
    });
  }

  async create(data, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_properties
         (developers_id, name, price, address, city, area, province, description,
          bedrooms, bathrooms, land_area, building_area, type, status)
       VALUES
         (:developersId, :name, :price, :address, :city, :area, :province, :description,
          :bedrooms, :bathrooms, :landArea, :buildingArea, COALESCE(:type, 'RUMAH'),
          COALESCE(:status, 'AVAILABLE'))
       RETURNING properties_id INTO :id`,
      {
        developersId: data.developersId,
        name: data.name,
        price: data.price,
        address: data.address ?? null,
        city: data.city,
        area: data.area ?? null,
        province: data.province,
        description: inClob(data.description),
        bedrooms: inNumber(data.bedrooms),
        bathrooms: inNumber(data.bathrooms),
        landArea: inNumber(data.landArea),
        buildingArea: inNumber(data.buildingArea),
        type: data.type ?? null,
        status: data.status ?? null,
        id: outNumber(),
      },
      tx
    );
    return result.outBinds.id[0];
  }

  async update(id, patch, tx) {
    await this.#db.write(
      `UPDATE gry_properties
          SET name = COALESCE(:name, name),
              price = COALESCE(:price, price),
              address = COALESCE(:address, address),
              city = COALESCE(:city, city),
              area = COALESCE(:area, area),
              province = COALESCE(:province, province),
              description = COALESCE(:description, description),
              developers_id = COALESCE(:developersId, developers_id),
              bedrooms = COALESCE(:bedrooms, bedrooms),
              bathrooms = COALESCE(:bathrooms, bathrooms),
              land_area = COALESCE(:landArea, land_area),
              building_area = COALESCE(:buildingArea, building_area),
              type = COALESCE(:type, type),
              status = COALESCE(:status, status),
              updated_at = SYSTIMESTAMP
        WHERE properties_id = :id`,
      {
        id,
        name: patch.name ?? null,
        price: inNumber(patch.price),
        address: patch.address ?? null,
        city: patch.city ?? null,
        area: patch.area ?? null,
        province: patch.province ?? null,
        description: inClob(patch.description),
        developersId: inNumber(patch.developersId),
        bedrooms: inNumber(patch.bedrooms),
        bathrooms: inNumber(patch.bathrooms),
        landArea: inNumber(patch.landArea),
        buildingArea: inNumber(patch.buildingArea),
        type: patch.type ?? null,
        status: patch.status ?? null,
      },
      tx
    );
  }

  async setStatus(id, status, tx) {
    await this.#db.write(
      `UPDATE gry_properties
          SET status = :status, updated_at = SYSTIMESTAMP
        WHERE properties_id = :id`,
      { id, status },
      tx
    );
  }

  /** Pengajuan aktif = belum APPROVED maupun REJECTED. */
  async findUsage(id, tx) {
    const result = await this.#db.read(
      `SELECT (SELECT COUNT(*) FROM gry_applications
                WHERE properties_id = :id
                  AND status NOT IN ('APPROVED', 'REJECTED')) AS active_applications,
              (SELECT COUNT(*) FROM gry_applications WHERE properties_id = :id) AS applications,
              (SELECT COUNT(*) FROM gry_simulations WHERE properties_id = :id) AS simulations
         FROM dual`,
      { id },
      tx
    );
    const row = toCamel(result.rows[0]);
    return {
      activeApplications: Number(row.activeApplications),
      applications: Number(row.applications),
      simulations: Number(row.simulations),
    };
  }

  async remove(id, tx) {
    await this.#db.write('DELETE FROM gry_properties WHERE properties_id = :id', { id }, tx);
  }
}

function buildPropertyFilter({ city, province, minPrice, maxPrice, minBedrooms, type, status, developersId, q }) {
  const where = ['1 = 1'];
  const binds = {};

  // Rumah yang sudah terjual tidak muncul di pencarian nasabah: default-nya
  // hanya AVAILABLE. ADMIN memakai status=ALL.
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
  if (minBedrooms !== undefined && minBedrooms !== null) {
    where.push('p.bedrooms >= :minBedrooms');
    binds.minBedrooms = minBedrooms;
  }
  if (type) {
    where.push('p.type = :type');
    binds.type = type;
  }
  if (developersId) {
    where.push('p.developers_id = :developersId');
    binds.developersId = developersId;
  }
  if (q) {
    // Nama, area, atau kota. Wildcard LIKE dari klien dicari sebagai huruf.
    where.push(
      "(UPPER(p.name) LIKE :q ESCAPE '\\' OR UPPER(p.area) LIKE :q ESCAPE '\\' OR UPPER(p.city) LIKE :q ESCAPE '\\')"
    );
    binds.q = `%${String(q).toUpperCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  }

  return { where, binds };
}

export default PropertyRepository;
