import BaseRepository from '../database/BaseRepository.js';
import { toCamel, toBoolean, outNumber, inNumber } from '../database/mapper.js';

const COLUMNS = 'branches_id, name, address, city, estimated_processing_days, is_active';

function toBranch(row) {
  const r = toCamel(row);
  return {
    branchesId: r.branchesId,
    name: r.name,
    address: r.address,
    city: r.city,
    estimatedProcessingDays: r.estimatedProcessingDays ?? null,
    isActive: toBoolean(r.isActive),
  };
}

/** Kantor cabang (gry_branches, 12-handoff.sql). */
class BranchRepository {
  #db = new BaseRepository();

  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_branches WHERE branches_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toBranch);
  }

  /** @param {{city?: string, q?: string, includeInactive?: boolean, limit?: number}} filter */
  async list({ city, q, includeInactive = false, limit = 100 } = {}) {
    const where = ['1 = 1'];
    const binds = { limit };
    if (!includeInactive) where.push('is_active = 1');
    if (city) {
      where.push('UPPER(city) = :city');
      binds.city = city.toUpperCase();
    }
    if (q) {
      where.push("(UPPER(name) LIKE :q ESCAPE '\\' OR UPPER(address) LIKE :q ESCAPE '\\')");
      binds.q = `%${q.toUpperCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    }
    const result = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_branches WHERE ${where.join(' AND ')}
        ORDER BY name FETCH FIRST :limit ROWS ONLY`,
      binds
    );
    return BaseRepository.all(result, toBranch);
  }

  async create(data, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_branches (name, address, city, estimated_processing_days, is_active)
       VALUES (:name, :address, :city, :days, :isActive)
       RETURNING branches_id INTO :id`,
      {
        name: data.name,
        address: data.address,
        city: data.city,
        days: inNumber(data.estimatedProcessingDays),
        isActive: data.isActive === false ? 0 : 1,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async update(id, data, tx) {
    await this.#db.write(
      `UPDATE gry_branches
          SET name = COALESCE(:name, name),
              address = COALESCE(:address, address),
              city = COALESCE(:city, city),
              estimated_processing_days = CASE WHEN :setDays = 1 THEN :days ELSE estimated_processing_days END,
              is_active = COALESCE(:isActive, is_active),
              updated_at = SYSTIMESTAMP
        WHERE branches_id = :id`,
      {
        id,
        name: data.name ?? null,
        address: data.address ?? null,
        city: data.city ?? null,
        setDays: data.estimatedProcessingDays === undefined ? 0 : 1,
        days: inNumber(data.estimatedProcessingDays),
        isActive: inNumber(data.isActive === undefined ? null : data.isActive ? 1 : 0),
      },
      tx
    );
    return this.findById(id, tx);
  }
}

export default BranchRepository;
