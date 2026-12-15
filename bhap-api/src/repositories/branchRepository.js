import BaseRepository from '../database/BaseRepository.js';
import { plain, toBoolean } from '../database/mapper.js';
import { Branch } from '../database/models/index.js';
import { Op, now, containsText, equalsIgnoreCase } from '../database/sql.js';

const ATTRIBUTES = [
  'branchesId', 'name', 'address', 'city', 'estimatedProcessingDays', 'isActive', 'latitude', 'longitude',
];

function toBranch(row) {
  const r = plain(row);
  return {
    branchesId: r.branchesId,
    name: r.name,
    address: r.address,
    city: r.city,
    estimatedProcessingDays: r.estimatedProcessingDays ?? null,
    isActive: toBoolean(r.isActive),
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
  };
}

/** Kantor cabang (gry_branches, 12-handoff.sql). */
class BranchRepository {
  #db = new BaseRepository();

  async findById(id, tx) {
    const row = await this.#db.run(() =>
      Branch.findByPk(id, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toBranch(row) : null;
  }

  /** @param {{city?: string, q?: string, includeInactive?: boolean, limit?: number|null}} filter (limit null = semua) */
  async list({ city, q, includeInactive = false, limit = 100 } = {}) {
    const and = [];
    if (!includeInactive) and.push({ isActive: 1 });
    if (city) and.push(equalsIgnoreCase('Branch.CITY', city));
    if (q) and.push({ [Op.or]: [containsText('Branch.NAME', q), containsText('Branch.ADDRESS', q)] });

    const rows = await this.#db.run(() =>
      Branch.findAll({
        attributes: ATTRIBUTES,
        where: { [Op.and]: and },
        order: [['name', 'ASC']],
        ...(limit ? { limit } : {}),
        raw: true,
      })
    );
    return rows.map(toBranch);
  }

  async create(data, tx) {
    const created = await this.#db.run(() =>
      Branch.create(
        {
          name: data.name,
          address: data.address,
          city: data.city,
          estimatedProcessingDays: data.estimatedProcessingDays ?? null,
          isActive: data.isActive === false ? 0 : 1,
          latitude: data.latitude ?? null,
          longitude: data.longitude ?? null,
        },
        BaseRepository.options(tx)
      )
    );
    return this.findById(created.branchesId, tx);
  }

  /**
   * PATCH: field null/undefined tidak diubah, kecuali estimatedProcessingDays,
   * latitude, longitude (undefined = tidak diubah, null = dikosongkan).
   */
  async update(id, data, tx) {
    const values = { updatedAt: now() };
    if (data.name != null) values.name = data.name;
    if (data.address != null) values.address = data.address;
    if (data.city != null) values.city = data.city;
    if (data.estimatedProcessingDays !== undefined) values.estimatedProcessingDays = data.estimatedProcessingDays;
    if (data.isActive != null) values.isActive = data.isActive ? 1 : 0;
    if (data.latitude !== undefined) values.latitude = data.latitude;
    if (data.longitude !== undefined) values.longitude = data.longitude;

    await this.#db.run(() =>
      Branch.update(values, { where: { branchesId: id }, ...BaseRepository.options(tx) })
    );
    return this.findById(id, tx);
  }
}

export default BranchRepository;
