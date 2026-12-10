import BaseRepository from '../database/BaseRepository.js';
import {
  toCamel,
  toBoolean,
  fromBoolean,
  toDateOnly,
  outNumber,
  inNumber,
  paginationClause,
  paginationBinds,
} from '../database/mapper.js';

/**
 * gry_developers: name, contact_person, phone, is_active, created_at
 * + email, address, pks_valid_until, updated_at (sql/12-handoff.sql).
 */

const DEV_COLUMNS = `
  d.developers_id, d.name, d.contact_person, d.phone, d.email, d.address,
  d.pks_valid_until, d.is_active, d.created_at, d.updated_at,
  (SELECT COUNT(*) FROM gry_properties p WHERE p.developers_id = d.developers_id) AS property_count`;

function toDeveloper(row) {
  const r = toCamel(row);
  return {
    developersId: r.developersId,
    name: r.name,
    contactPerson: r.contactPerson ?? null,
    phone: r.phone ?? null,
    email: r.email ?? null,
    address: r.address ?? null,
    // DATE tanpa jam supaya pergeseran zona waktu tidak menggesernya.
    pksValidUntil: toDateOnly(r.pksValidUntil),
    propertyCount: Number(r.propertyCount ?? 0),
    isActive: toBoolean(r.isActive),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt ?? null,
  };
}

class DeveloperRepository {
  #db = new BaseRepository();

  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${DEV_COLUMNS} FROM gry_developers d WHERE d.developers_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toDeveloper);
  }

  async list(page) {
    const total = await this.#db.read('SELECT COUNT(*) AS total FROM gry_developers');
    const rows = await this.#db.read(
      `SELECT ${DEV_COLUMNS} FROM gry_developers d
        ORDER BY d.name ASC, d.developers_id ASC
        ${paginationClause()}`,
      paginationBinds(page)
    );
    return {
      items: BaseRepository.all(rows, toDeveloper),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  /** E1 publik: developer aktif saja, untuk pilihan filter katalog. */
  async listPublic() {
    const rows = await this.#db.read(
      `SELECT ${DEV_COLUMNS} FROM gry_developers d
        WHERE d.is_active = 1
        ORDER BY d.name ASC, d.developers_id ASC`
    );
    return BaseRepository.all(rows, (row) => {
      const developer = toDeveloper(row);
      return {
        developersId: developer.developersId,
        name: developer.name,
        propertyCount: developer.propertyCount,
      };
    });
  }

  async findByName(name, tx) {
    const result = await this.#db.read(
      `SELECT developers_id FROM gry_developers WHERE UPPER(TRIM(name)) = UPPER(TRIM(:name))`,
      { name },
      tx
    );
    return BaseRepository.first(result, (row) => toCamel(row));
  }

  async create({ name, contactPerson, phone, email, address, pksValidUntil }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_developers (name, contact_person, phone, email, address, pks_valid_until)
       VALUES (:name, :contactPerson, :phone, :email, :address, TO_DATE(:pksValidUntil, 'YYYY-MM-DD'))
       RETURNING developers_id INTO :id`,
      {
        name,
        contactPerson: contactPerson ?? null,
        phone: phone ?? null,
        email: email ?? null,
        address: address ?? null,
        pksValidUntil: pksValidUntil ?? null,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  /**
   * pksValidUntil: undefined = tidak diubah, null = dikosongkan. Karena itu
   * kolom ini tidak memakai COALESCE seperti kolom lain.
   */
  async update(id, { name, contactPerson, phone, email, address, pksValidUntil, isActive }, tx) {
    await this.#db.write(
      `UPDATE gry_developers
          SET name = COALESCE(:name, name),
              contact_person = COALESCE(:contactPerson, contact_person),
              phone = COALESCE(:phone, phone),
              email = COALESCE(:email, email),
              address = COALESCE(:address, address),
              pks_valid_until = CASE WHEN :pksSet = 1 THEN TO_DATE(:pksValidUntil, 'YYYY-MM-DD')
                                     ELSE pks_valid_until END,
              is_active = COALESCE(:isActive, is_active),
              updated_at = SYSTIMESTAMP
        WHERE developers_id = :id`,
      {
        id,
        name: name ?? null,
        contactPerson: contactPerson ?? null,
        phone: phone ?? null,
        email: email ?? null,
        address: address ?? null,
        pksSet: pksValidUntil === undefined ? 0 : 1,
        pksValidUntil: pksValidUntil ?? null,
        isActive: inNumber(fromBoolean(isActive)),
      },
      tx
    );
    return this.findById(id, tx);
  }
}

export default DeveloperRepository;
