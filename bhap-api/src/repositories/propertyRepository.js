import BaseRepository from '../database/BaseRepository.js';
import { plain, pageOptions, toBoolean, fromBoolean } from '../database/mapper.js';
import { Application, Developer, Property, PropertyFacility, Simulation } from '../database/models/index.js';
import { Op, now, literal, subquery, containsText, inIgnoreCase } from '../database/sql.js';
import { APPROVED_STATUSES, ACTIVE_APPLICATION_STATUSES, UNDECIDED_STATUSES, PROPERTY_STATUS } from '../constants.js';

/**
 * Properti katalog (F1-F10). Kolom area, bedrooms, bathrooms, land_area,
 * building_area, type ditambahkan sql/12-handoff.sql; informasi properti
 * (cluster_tower s.d. subsidy_status) dan gry_property_facilities oleh
 * sql/15-property-detail.sql; unit_quota, latitude, longitude oleh
 * sql/16-fe-requests.sql.
 */

// Informasi properti F2. has* disimpan 0/1, di JSON boolean.
const INFO_ATTRIBUTES = [
  'clusterTower', 'blockFloor', 'electricityWatt', 'hasPdamLine', 'hasPhoneLine',
  'certificateType', 'subsidyStatus',
];
const BOOLEAN_INFO = new Set(['hasPdamLine', 'hasPhoneLine']);

// Field opsional yang bisa dikosongkan lewat PATCH (kirim null).
const CLEARABLE_FIELDS = ['area', 'description', ...INFO_ATTRIBUTES, 'unitQuota', 'latitude', 'longitude'];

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

// A1: unit terjual = pengajuan "sudah disetujui" (APPROVED, AKAD_SCHEDULED,
// COMPLETED). Menghitung APPROVED saja membuat unit kembali tersedia begitu
// akad dijadwalkan.
const APPROVED_IN = APPROVED_STATUSES.map((s) => `'${s}'`).join(', ');
const APPROVED_COUNT_SQL = `SELECT COUNT(*) FROM gry_applications a
      WHERE a.properties_id = "Property"."PROPERTIES_ID" AND a.status IN (${APPROVED_IN})`;

// Properti dari developer nonaktif tidak tampil di katalog (selain ADMIN/STAFF).
const DEVELOPER_ACTIVE_SQL = `EXISTS (SELECT 1 FROM gry_developers d
      WHERE d.developers_id = "Property"."DEVELOPERS_ID" AND d.is_active = 1)`;

/** Sisa unit: null bila tanpa kuota, tidak pernah negatif. */
function unitsRemaining(unitQuota, approvedCount) {
  if (unitQuota === null || unitQuota === undefined) return null;
  return Math.max(0, Number(unitQuota) - Number(approvedCount ?? 0));
}

// Daftar sengaja tidak mengambil description: CLOB-nya hanya untuk detail.
const LIST_ATTRIBUTES = [
  'propertiesId', 'developersId', 'name', 'price', 'city', 'area', 'province',
  'bedrooms', 'bathrooms', 'landArea', 'buildingArea', 'type', 'status',
  'unitQuota', 'latitude', 'longitude',
  'createdAt', 'updatedAt',
  subquery(APPROVED_COUNT_SQL, 'approvedCount'),
  subquery(
    `SELECT MIN(i.property_images_id) FROM gry_property_images i
      WHERE i.properties_id = "Property"."PROPERTIES_ID" AND i.is_primary = 1`,
    'primaryImageId'
  ),
];

// INNER JOIN developer (setiap properti punya developer).
const developerJoin = (attributes = ['name', 'isActive']) => [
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
    unitQuota: r.unitQuota ?? null,
    unitsRemaining: unitsRemaining(r.unitQuota, r.approvedCount),
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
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
    return r ? { ...toListItem(r), address: r.address ?? null, developerActive: toBoolean(r.developer.isActive) } : null;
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
      developerAttributes: ['name', 'description', 'logoKey', 'phone', 'email', 'isActive'],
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
        description: r.developer.description ?? null,
        logoKey: r.developer.logoKey ?? null,
        propertyCount: Number(r.developerPropertyCount ?? 0),
        phone: r.developer.phone ?? null,
        email: r.developer.email ?? null,
        isActive: toBoolean(r.developer.isActive),
      },
    };
  }

  /**
   * A1: kunci baris properti (SELECT ... FOR UPDATE) lalu hitung sisa unit.
   * Dipakai saat pemutus menyetujui (L3), di dalam transaksi keputusan: dua
   * pemutus yang menyetujui unit terakhir bersamaan akan berurutan, bukan
   * sama-sama lolos.
   * @returns {Promise<{unitQuota: number|null, approvedCount: number, unitsRemaining: number|null}|null>}
   */
  async lockQuota(id, tx) {
    const options = BaseRepository.options(tx);
    const row = await this.#db.run(() =>
      Property.findOne({
        attributes: ['propertiesId', 'unitQuota', 'status'],
        where: { propertiesId: id },
        lock: true,
        raw: true,
        ...options,
      })
    );
    if (!row) return null;
    const approvedCount = await this.#db.run(() =>
      Application.count({ where: { propertiesId: id, status: { [Op.in]: APPROVED_STATUSES } }, ...options })
    );
    return {
      status: row.status ?? null,
      unitQuota: row.unitQuota ?? null,
      approvedCount,
      unitsRemaining: unitsRemaining(row.unitQuota, approvedCount),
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

  /** F10: kota yang punya properti tersedia (developer aktif), beserta jumlahnya. */
  async locations() {
    const rows = await this.#db.run(() =>
      Property.findAll({
        attributes: ['city', [literal('MIN("Property"."PROVINCE")'), 'province'], [literal('COUNT(*)'), 'propertyCount']],
        where: {
          [Op.and]: [
            { status: PROPERTY_STATUS.AVAILABLE, name: { [Op.notLike]: 'UJI%' } },
            literal(DEVELOPER_ACTIVE_SQL),
          ],
        },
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
          unitQuota: data.unitQuota ?? null,
          latitude: data.latitude ?? null,
          longitude: data.longitude ?? null,
          ...Object.fromEntries(INFO_ATTRIBUTES.map((field) => [field, toColumn(field, data[field] ?? null)])),
        },
        BaseRepository.options(tx)
      )
    );
    if (data.facilities?.length) await this.replaceFacilities(created.propertiesId, data.facilities, tx);
    return created.propertiesId;
  }

  /**
   * PATCH: field yang tidak dikirim tidak diubah. Field wajib yang dikirim
   * null juga diabaikan; field opsional (CLEARABLE_FIELDS) yang dikirim null
   * dikosongkan. facilities (bila ada) mengganti seluruh daftar.
   */
  async update(id, patch, tx) {
    const required = [
      'name', 'price', 'address', 'city', 'province', 'developersId',
      'bedrooms', 'bathrooms', 'landArea', 'buildingArea', 'type', 'status',
    ];
    const values = { updatedAt: now() };
    for (const field of required) {
      if (patch[field] != null) values[field] = patch[field];
    }
    for (const field of CLEARABLE_FIELDS) {
      if (patch[field] !== undefined) values[field] = patch[field] === null ? null : toColumn(field, patch[field]);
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

  /**
   * Pengajuan aktif = "masih berjalan" (selain COMPLETED dan REJECTED),
   * termasuk yang sudah disetujui tetapi akadnya belum selesai.
   * undecidedApplications = belum diputus (dasar larangan menandai SOLD).
   */
  async findUsage(id, tx) {
    const options = BaseRepository.options(tx);
    const [activeApplications, undecidedApplications, applications, simulations] = await this.#db.run(() =>
      Promise.all([
        Application.count({
          where: { propertiesId: id, status: { [Op.in]: ACTIVE_APPLICATION_STATUSES } },
          ...options,
        }),
        Application.count({
          where: { propertiesId: id, status: { [Op.in]: UNDECIDED_STATUSES } },
          ...options,
        }),
        Application.count({ where: { propertiesId: id }, ...options }),
        Simulation.count({ where: { propertiesId: id }, ...options }),
      ])
    );
    return { activeApplications, undecidedApplications, applications, simulations };
  }

  async remove(id, tx) {
    const options = BaseRepository.options(tx);
    await this.#db.run(async () => {
      await PropertyFacility.destroy({ where: { propertiesId: id }, ...options });
      await Property.destroy({ where: { propertiesId: id }, ...options });
    });
  }
}

/** Nilai tunggal atau daftar (A4, city=Bekasi,Bogor) -> daftar. */
const asList = (value) => (Array.isArray(value) ? value : [value]);

/**
 * Filter katalog -> where Sequelize. Semua kolom milik gry_properties.
 * city/province/type boleh beberapa nilai (OR di dalam satu filter, AND antar filter).
 * activeDeveloperOnly: sembunyikan properti developer nonaktif (katalog publik).
 */
function buildPropertyFilter({
  city, province, minPrice, maxPrice, minBedrooms, type, status, developersId, q, activeDeveloperOnly,
}) {
  const and = [];

  // Rumah yang sudah terjual tidak muncul di pencarian nasabah: default-nya
  // hanya AVAILABLE. ADMIN memakai status=ALL.
  if (status !== 'ALL') and.push({ status: status ?? PROPERTY_STATUS.AVAILABLE });
  if (activeDeveloperOnly) and.push(literal(DEVELOPER_ACTIVE_SQL));
  if (city) and.push(inIgnoreCase('Property.CITY', asList(city)));
  if (province) and.push(inIgnoreCase('Property.PROVINCE', asList(province)));
  if (minPrice !== undefined && minPrice !== null) and.push({ price: { [Op.gte]: minPrice } });
  if (maxPrice !== undefined && maxPrice !== null) and.push({ price: { [Op.lte]: maxPrice } });
  if (minBedrooms !== undefined && minBedrooms !== null) and.push({ bedrooms: { [Op.gte]: minBedrooms } });
  if (type) and.push({ type: { [Op.in]: asList(type) } });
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
