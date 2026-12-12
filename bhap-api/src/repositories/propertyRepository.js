import BaseRepository from '../database/BaseRepository.js';
import { plain, pageOptions, toBoolean, fromBoolean } from '../database/mapper.js';
import { Application, Developer, Property, PropertyFacility, Simulation } from '../database/models/index.js';
import { Op, now, literal, subquery, containsText, equalsIgnoreCase } from '../database/sql.js';
import { PROPERTY_STATUS } from '../constants.js';

/**
 * Properti katalog (F1-F10). Kolom area, bedrooms, bathrooms, land_area,
 * building_area, type ditambahkan sql/12-handoff.sql; informasi properti
 * (cluster_tower s.d. subsidy_status) dan gry_property_facilities oleh
 * sql/15-property-detail.sql.
 */

// Informasi properti F2. has* disimpan 0/1, di JSON boolean.
const INFO_ATTRIBUTES = [
  'clusterTower', 'blockFloor', 'electricityWatt', 'hasPdamLine', 'hasPhoneLine',
  'certificateType', 'subsidyStatus',
];
const BOOLEAN_INFO = new Set(['hasPdamLine', 'hasPhoneLine']);

function toInfo(r) {
  return {
    clusterTower: r.clusterTower ?? null,
    blockFloor: r.blockFloor ?? null,
    electricityWatt: r.electricityWatt ?? null,
    hasPdamLine: toBoolean(r.hasPdamLine),
    hasPhoneLine: toBoolean(r.hasPhoneLine),
    certificateType: r.certificateType ?? null,
    subsidyStatus: r.subsidyStatus ?? null,
  };
}

/** Nilai kolom dari body API (boolean -> 0/1). */
const toColumn = (field, value) => (BOOLEAN_INFO.has(field) ? fromBoolean(value) : value);

// Daftar sengaja tidak mengambil description: CLOB-nya hanya untuk detail.
const LIST_ATTRIBUTES = [
  'propertiesId', 'developersId', 'name', 'price', 'city', 'area', 'province',
  'bedrooms', 'bathrooms', 'landArea', 'buildingArea', 'type', 'status',
  'createdAt', 'updatedAt',
  subquery(
    `SELECT MIN(i.property_images_id) FROM gry_property_images i
      WHERE i.properties_id = "Property"."PROPERTIES_ID" AND i.is_primary = 1`,
    'primaryImageId'
  ),
];

// INNER JOIN developer (setiap properti punya developer).
const developerJoin = (attributes = ['name']) => [
  { model: Developer, as: 'developer', attributes, required: true },
];

const SORTS = Object.freeze({
  price: [['price', 'ASC'], ['propertiesId', 'ASC']],
  '-price': [['price', 'DESC'], ['propertiesId', 'DESC']],
  newest: [['createdAt', 'DESC'], ['propertiesId', 'DESC']],
});

function toListItem(r) {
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
    developerName: r.developer?.name,
    primaryImageId: r.primaryImageId ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

class PropertyRepository {
  #db = new BaseRepository();

  /** Satu properti beserta developernya, atau null. */
  async #findOne(id, { attributes, developerAttributes, tx }) {
    const row = await this.#db.run(() =>
      Property.findOne({
        attributes,
        include: developerJoin(developerAttributes),
        where: { propertiesId: id },
        raw: true,
        nest: true,
        ...BaseRepository.options(tx),
      })
    );
    return row ? plain(row) : null;
  }

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit.
   */
  async findById(id, tx) {
    const r = await this.#findOne(id, { attributes: [...LIST_ATTRIBUTES, 'address'], tx });
    return r ? { ...toListItem(r), address: r.address ?? null } : null;
  }

  /**
   * findById + informasi properti + facilities (dirangkai "a, b, c" supaya
   * audit mencatatnya sebagai satu nilai). Untuk snapshot audit F4/F5.
   */
  async findForAudit(id, tx) {
    const r = await this.#findOne(id, { attributes: [...LIST_ATTRIBUTES, 'address', ...INFO_ATTRIBUTES], tx });
    if (!r) return null;
    const facilities = await this.listFacilities(id, tx);
    return {
      ...toListItem(r),
      address: r.address ?? null,
      ...toInfo(r),
      facilities: facilities.length > 0 ? facilities.join(', ') : null,
    };
  }

  /** Nama fasilitas, urut sort_order. */
  async listFacilities(id, tx) {
    const rows = await this.#db.run(() =>
      PropertyFacility.findAll({
        attributes: ['name'],
        where: { propertiesId: id },
        order: [['sortOrder', 'ASC'], ['propertyFacilitiesId', 'ASC']],
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    return rows.map((row) => row.name);
  }

  /**
   * Mengganti seluruh daftar fasilitas: [] mengosongkan. Nama sudah unik
   * (lihat validator), urutan array menjadi sort_order.
   */
  async replaceFacilities(id, names, tx) {
    const options = BaseRepository.options(tx);
    await this.#db.run(async () => {
      await PropertyFacility.destroy({ where: { propertiesId: id }, ...options });
      if (names.length > 0) {
        await PropertyFacility.bulkCreate(
          names.map((name, index) => ({ propertiesId: id, name, sortOrder: index + 1 })),
          options
        );
      }
    });
  }

  /** F2: item daftar + description, address, informasi properti, facilities[], developer{}. */
  async findDetailById(id, tx) {
    const r = await this.#findOne(id, {
      attributes: [
        ...LIST_ATTRIBUTES,
        'address',
        'description',
        ...INFO_ATTRIBUTES,
        // Jumlah seluruh properti developer (contoh F4: bertambah walau INACTIVE).
        subquery(
          'SELECT COUNT(*) FROM gry_properties x WHERE x.developers_id = "Property"."DEVELOPERS_ID"',
          'developerPropertyCount'
        ),
      ],
      developerAttributes: ['name', 'phone', 'email'],
      tx,
    });
    if (!r) return null;

    return {
      ...toListItem(r),
      description: r.description ?? null,
      address: r.address ?? null,
      ...toInfo(r),
      facilities: await this.listFacilities(id, tx),
      developer: {
        developersId: r.developersId,
        name: r.developer.name,
        propertyCount: Number(r.developerPropertyCount ?? 0),
        phone: r.developer.phone ?? null,
        email: r.developer.email ?? null,
      },
    };
  }

  /**
   * @param {object} filter
   * @param {string} [filter.status] 'ALL' untuk melewati penyaringan
   */
  async search(filter, page) {
    const where = buildPropertyFilter(filter);

    const total = await this.#db.run(() => Property.count({ where }));
    const rows = await this.#db.run(() =>
      Property.findAll({
        attributes: LIST_ATTRIBUTES,
        include: developerJoin(),
        where,
        order: SORTS[filter.sort] ?? SORTS.newest,
        ...pageOptions(page),
        raw: true,
        nest: true,
      })
    );

    return { items: rows.map((row) => toListItem(plain(row))), total };
  }

  /** F10: kota yang punya properti tersedia, beserta jumlahnya. */
  async locations() {
    const rows = await this.#db.run(() =>
      Property.findAll({
        attributes: ['city', [literal('MIN("Property"."PROVINCE")'), 'province'], [literal('COUNT(*)'), 'propertyCount']],
        where: { status: PROPERTY_STATUS.AVAILABLE, name: { [Op.notLike]: 'UJI%' } },
        group: ['city'],
        order: [[literal('COUNT(*)'), 'DESC'], ['city', 'ASC']],
        raw: true,
      })
    );
    return rows.map((r) => ({ city: r.city, province: r.province, propertyCount: Number(r.propertyCount) }));
  }

  async create(data, tx) {
    const created = await this.#db.run(() =>
      Property.create(
        {
          developersId: data.developersId,
          name: data.name,
          price: data.price,
          address: data.address ?? null,
          city: data.city,
          area: data.area ?? null,
          province: data.province,
          description: data.description ?? null,
          bedrooms: data.bedrooms ?? null,
          bathrooms: data.bathrooms ?? null,
          landArea: data.landArea ?? null,
          buildingArea: data.buildingArea ?? null,
          type: data.type ?? 'RUMAH',
          status: data.status ?? PROPERTY_STATUS.AVAILABLE,
          ...Object.fromEntries(INFO_ATTRIBUTES.map((field) => [field, toColumn(field, data[field] ?? null)])),
        },
        BaseRepository.options(tx)
      )
    );
    if (data.facilities?.length) await this.replaceFacilities(created.propertiesId, data.facilities, tx);
    return created.propertiesId;
  }

  /** PATCH: field null/undefined tidak diubah; facilities (bila ada) mengganti seluruh daftar. */
  async update(id, patch, tx) {
    const fields = [
      'name', 'price', 'address', 'city', 'area', 'province', 'description', 'developersId',
      'bedrooms', 'bathrooms', 'landArea', 'buildingArea', 'type', 'status', ...INFO_ATTRIBUTES,
    ];
    const values = { updatedAt: now() };
    for (const field of fields) {
      if (patch[field] != null) values[field] = toColumn(field, patch[field]);
    }
    await this.#db.run(() =>
      Property.update(values, { where: { propertiesId: id }, ...BaseRepository.options(tx) })
    );
    if (Array.isArray(patch.facilities)) await this.replaceFacilities(id, patch.facilities, tx);
  }

  async setStatus(id, status, tx) {
    await this.#db.run(() =>
      Property.update({ status, updatedAt: now() }, { where: { propertiesId: id }, ...BaseRepository.options(tx) })
    );
  }

  /** Pengajuan aktif = belum APPROVED maupun REJECTED. */
  async findUsage(id, tx) {
    const options = BaseRepository.options(tx);
    const [activeApplications, applications, simulations] = await this.#db.run(() =>
      Promise.all([
        Application.count({
          where: { propertiesId: id, status: { [Op.notIn]: ['APPROVED', 'REJECTED'] } },
          ...options,
        }),
        Application.count({ where: { propertiesId: id }, ...options }),
        Simulation.count({ where: { propertiesId: id }, ...options }),
      ])
    );
    return { activeApplications, applications, simulations };
  }

  async remove(id, tx) {
    const options = BaseRepository.options(tx);
    await this.#db.run(async () => {
      await PropertyFacility.destroy({ where: { propertiesId: id }, ...options });
      await Property.destroy({ where: { propertiesId: id }, ...options });
    });
  }
}

/** Filter katalog -> where Sequelize. Semua kolom milik gry_properties. */
function buildPropertyFilter({ city, province, minPrice, maxPrice, minBedrooms, type, status, developersId, q }) {
  const and = [];

  // Rumah yang sudah terjual tidak muncul di pencarian nasabah: default-nya
  // hanya AVAILABLE. ADMIN memakai status=ALL.
  if (status !== 'ALL') and.push({ status: status ?? PROPERTY_STATUS.AVAILABLE });
  if (city) and.push(equalsIgnoreCase('Property.CITY', city));
  if (province) and.push(equalsIgnoreCase('Property.PROVINCE', province));
  if (minPrice !== undefined && minPrice !== null) and.push({ price: { [Op.gte]: minPrice } });
  if (maxPrice !== undefined && maxPrice !== null) and.push({ price: { [Op.lte]: maxPrice } });
  if (minBedrooms !== undefined && minBedrooms !== null) and.push({ bedrooms: { [Op.gte]: minBedrooms } });
  if (type) and.push({ type });
  if (developersId) and.push({ developersId });
  if (q) {
    // Nama, area, atau kota. Karakter % dan _ dari klien dicari sebagai huruf.
    and.push({
      [Op.or]: [containsText('Property.NAME', q), containsText('Property.AREA', q), containsText('Property.CITY', q)],
    });
  }

  return { [Op.and]: and };
}

export default PropertyRepository;
