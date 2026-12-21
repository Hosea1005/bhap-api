import BaseRepository from '../database/BaseRepository.js';
import { plain, toBoolean, fromBoolean, toDateOnly, pageOptions } from '../database/mapper.js';
import { Developer } from '../database/models/index.js';
import { now, toDate, subquery, equalsTrimIgnoreCase } from '../database/sql.js';

/**
 * gry_developers: name, contact_person, phone, is_active, created_at
 * + email, address, pks_valid_until, updated_at (sql/12-handoff.sql)
 * + description, logo_key (sql/17-developer-profile.sql). logoKey = kunci
 * penyimpanan internal; klien menerima logoUrl (presenters/developer.js).
 */

const ATTRIBUTES = [
  'developersId', 'name', 'contactPerson', 'phone', 'email', 'address',
  'pksValidUntil', 'description', 'logoKey', 'isActive', 'createdAt', 'updatedAt',
  // Seluruh properti developer, termasuk yang INACTIVE.
  subquery(
    'SELECT COUNT(*) FROM gry_properties p WHERE p.developers_id = "Developer"."DEVELOPERS_ID"',
    'propertyCount'
  ),
];

const ORDER = [['name', 'ASC'], ['developersId', 'ASC']];

function toDeveloper(row) {
  const r = plain(row);
  return {
    developersId: r.developersId,
    name: r.name,
    contactPerson: r.contactPerson ?? null,
    phone: r.phone ?? null,
    email: r.email ?? null,
    address: r.address ?? null,
    // DATE tanpa jam supaya pergeseran zona waktu tidak menggesernya.
    pksValidUntil: toDateOnly(r.pksValidUntil),
    description: r.description ?? null,
    logoKey: r.logoKey ?? null,
    propertyCount: Number(r.propertyCount ?? 0),
    isActive: toBoolean(r.isActive),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt ?? null,
  };
}

class DeveloperRepository {
  #db = new BaseRepository();

  async findById(id, tx) {
    const row = await this.#db.run(() =>
      Developer.findByPk(id, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toDeveloper(row) : null;
  }

  async list(page) {
    const total = await this.#db.run(() => Developer.count());
    const rows = await this.#db.run(() =>
      Developer.findAll({ attributes: ATTRIBUTES, order: ORDER, ...pageOptions(page), raw: true })
    );
    return { items: rows.map(toDeveloper), total };
  }

  /** E1 publik: developer aktif saja, untuk pilihan filter katalog. */
  async listPublic() {
    const rows = await this.#db.run(() =>
      Developer.findAll({ attributes: ATTRIBUTES, where: { isActive: 1 }, order: ORDER, raw: true })
    );
    return rows.map((row) => {
      const developer = toDeveloper(row);
      return {
        developersId: developer.developersId,
        name: developer.name,
        description: developer.description,
        logoKey: developer.logoKey,
        propertyCount: developer.propertyCount,
      };
    });
  }

  async findByName(name, tx) {
    const row = await this.#db.run(() =>
      Developer.findOne({
        attributes: ['developersId'],
        where: equalsTrimIgnoreCase('Developer.NAME', name),
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    return row ? plain(row) : null;
  }

  async create({ name, contactPerson, phone, email, address, pksValidUntil, description }, tx) {
    const created = await this.#db.run(() =>
      Developer.create(
        {
          name,
          contactPerson: contactPerson ?? null,
          phone: phone ?? null,
          email: email ?? null,
          address: address ?? null,
          pksValidUntil: toDate(pksValidUntil),
          description: description ?? null,
        },
        BaseRepository.options(tx)
      )
    );
    return this.findById(created.developersId, tx);
  }

  /**
   * PATCH: field null/undefined tidak diubah. pksValidUntil,
   * description, logoKey: undefined = tidak diubah, null = dikosongkan.
   */
  async update(id, { name, contactPerson, phone, email, address, pksValidUntil, description, logoKey, isActive }, tx) {
    const values = { updatedAt: now() };
    if (name != null) values.name = name;
    if (contactPerson != null) values.contactPerson = contactPerson;
    if (phone != null) values.phone = phone;
    if (email != null) values.email = email;
    if (address != null) values.address = address;
    if (pksValidUntil !== undefined) values.pksValidUntil = toDate(pksValidUntil);
    if (description !== undefined) values.description = description;
    if (logoKey !== undefined) values.logoKey = logoKey;
    if (isActive != null) values.isActive = fromBoolean(isActive);

    await this.#db.run(() =>
      Developer.update(values, { where: { developersId: id }, ...BaseRepository.options(tx) })
    );
    return this.findById(id, tx);
  }
}

export default DeveloperRepository;
