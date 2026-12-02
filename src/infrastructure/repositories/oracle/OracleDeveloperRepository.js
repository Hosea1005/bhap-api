'use strict';

const BaseRepository = require('../../database/oracle/BaseRepository');
const {
  toCamel,
  toBoolean,
  fromBoolean,
  outNumber,
  paginationClause,
  paginationBinds,
} = require('../../database/oracle/mapper');
const { DeveloperRepository } = require('../../../domain/repositories');

/**
 * Kolom yang BENAR-BENAR ada di 01-ddl.sql:
 *   gry_developers : name, contact_person, phone, is_active, created_at
 * Tidak ada email maupun address pada developer.
 */

const DEV_COLUMNS = 'developers_id, name, contact_person, phone, is_active, created_at';

function toDeveloper(row) {
  const r = toCamel(row);
  return { ...r, isActive: toBoolean(r.isActive) };
}

class OracleDeveloperRepository extends DeveloperRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${DEV_COLUMNS} FROM gry_developers WHERE developers_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toDeveloper);
  }

  async list(page) {
    const total = await this.#db.read('SELECT COUNT(*) AS total FROM gry_developers');
    const rows = await this.#db.read(
      `SELECT ${DEV_COLUMNS} FROM gry_developers
        ORDER BY name ASC, developers_id ASC
        ${paginationClause()}`,
      paginationBinds(page)
    );
    return {
      items: BaseRepository.all(rows, toDeveloper),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  async create({ name, contactPerson, phone }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_developers (name, contact_person, phone)
       VALUES (:name, :contactPerson, :phone)
       RETURNING developers_id INTO :id`,
      { name, contactPerson: contactPerson ?? null, phone: phone ?? null, id: outNumber() },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async update(id, { name, contactPerson, phone, isActive }, tx) {
    await this.#db.write(
      `UPDATE gry_developers
          SET name = COALESCE(:name, name),
              contact_person = COALESCE(:contactPerson, contact_person),
              phone = COALESCE(:phone, phone),
              is_active = COALESCE(:isActive, is_active)
        WHERE developers_id = :id`,
      {
        id,
        name: name ?? null,
        contactPerson: contactPerson ?? null,
        phone: phone ?? null,
        isActive: isActive === undefined ? null : fromBoolean(isActive),
      },
      tx
    );
    return this.findById(id, tx);
  }
}

module.exports = OracleDeveloperRepository;
