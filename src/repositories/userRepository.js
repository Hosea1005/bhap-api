import BaseRepository from '../database/BaseRepository.js';
import {
  toCamel,
  toBoolean,
  toDateOnly,
  fromBoolean,
  outNumber,
  paginationClause,
  paginationBinds,
} from '../database/mapper.js';
import User from '../models/User.js';

const COLUMNS = `app_users_id, name, email, role, phone, is_active, created_at, updated_at`;

// properti -> kolom. Nama kolom berasal dari sini, tidak pernah dari input.
const IDENTITY_COLUMNS = Object.freeze({
  KTP: {
    nik: 'nik',
    ktpName: 'ktp_name',
    placeOfBirth: 'place_of_birth',
    birthDate: 'birth_date',
    gender: 'gender',
    bloodType: 'blood_type',
    address: 'address',
    rtRw: 'rt_rw',
    village: 'village',
    district: 'district',
    religion: 'religion',
    maritalStatus: 'marital_status',
    occupation: 'occupation',
    nationality: 'nationality',
    ktpValidUntil: 'ktp_valid_until',
  },
  NPWP: {
    npwpNumber: 'npwp_number',
    npwpName: 'npwp_name',
  },
});

function toIdentity(row) {
  const r = toCamel(row);
  const section = (docType, extractedAt) => {
    if (!extractedAt) return null;
    const entries = Object.keys(IDENTITY_COLUMNS[docType]).map((key) => [key, r[key] ?? null]);
    return { ...Object.fromEntries(entries), extractedAt };
  };

  const ktp = section('KTP', r.ktpExtractedAt);
  // birth_date bertipe DATE: dikirim tanpa jam supaya tidak bergeser sehari.
  if (ktp?.birthDate) ktp.birthDate = toDateOnly(r.birthDate);
  return { ktp, npwp: section('NPWP', r.npwpExtractedAt) };
}

function toUser(row, { withHash = false } = {}) {
  const r = toCamel(row);
  return new User({
    appUsersId: r.appUsersId,
    name: r.name,
    email: r.email,
    role: r.role,
    phone: r.phone,
    isActive: toBoolean(r.isActive),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    passwordHash: withHash ? r.passwordHash : undefined,
  });
}

class UserRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_app_users WHERE app_users_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, (row) => toUser(row));
  }

  /**
   * Dipakai login, jadi password_hash ikut diambil.
   * Email dibandingkan dalam huruf kecil: User.normalizeEmail() menjamin yang
   * tersimpan juga huruf kecil, sehingga perbandingan ini tidak perlu LOWER()
   * di kolom -- yang akan membuat index pada email tidak terpakai.
   */
  async findByEmail(email) {
    const result = await this.#db.read(
      `SELECT ${COLUMNS}, password_hash FROM gry_app_users WHERE email = :email`,
      { email: User.normalizeEmail(email) }
    );
    return BaseRepository.first(result, (row) => toUser(row, { withHash: true }));
  }

  async create({ name, email, passwordHash, role, phone }, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_app_users (name, email, password_hash, role, phone)
       VALUES (:name, :email, :passwordHash, :role, :phone)
       RETURNING app_users_id INTO :id`,
      {
        name,
        email: User.normalizeEmail(email),
        passwordHash,
        role,
        phone: phone ?? null,
        id: outNumber(),
      },
      tx
    );
    const appUsersId = result.outBinds.id[0];
    return new User({ appUsersId, name, email: User.normalizeEmail(email), role, phone, isActive: true });
  }

  async updateProfile(id, { name, phone }, tx) {
    // COALESCE: field yang tidak dikirim tetap bernilai lama, sehingga PATCH
    // parsial tidak diam-diam mengosongkan kolom yang tidak disebut.
    await this.#db.write(
      `UPDATE gry_app_users
          SET name = COALESCE(:name, name),
              phone = COALESCE(:phone, phone),
              updated_at = SYSTIMESTAMP
        WHERE app_users_id = :id`,
      { id, name: name ?? null, phone: phone ?? null },
      tx
    );
    return this.findById(id, tx);
  }

  async updatePassword(id, passwordHash, tx) {
    await this.#db.write(
      `UPDATE gry_app_users
          SET password_hash = :passwordHash, updated_at = SYSTIMESTAMP
        WHERE app_users_id = :id`,
      { id, passwordHash },
      tx
    );
  }

  /**
   * Menyimpan data identitas hasil ekstraksi KTP/NPWP (kolom dari
   * sql/08-identitas-user.sql). Field yang tidak dikirim mempertahankan nilai
   * lama. name milik akun tidak disentuh; nama di dokumen disimpan terpisah.
   *
   * Kolom-kolom ini sengaja tidak masuk COLUMNS: login dan profil tetap jalan
   * pada database yang belum menjalankan skrip 08, dan data identitas tidak
   * ikut terbawa ke response mana pun.
   */
  async updateIdentity(id, docType, profile, tx) {
    const columns = IDENTITY_COLUMNS[docType];
    const assignments = Object.entries(columns).map(([key, column]) =>
      key === 'birthDate'
        ? `${column} = COALESCE(TO_DATE(:${key}, 'YYYY-MM-DD'), ${column})`
        : `${column} = COALESCE(:${key}, ${column})`
    );
    const binds = Object.fromEntries(Object.keys(columns).map((key) => [key, profile[key] ?? null]));

    await this.#db.write(
      `UPDATE gry_app_users
          SET ${assignments.join(',\n              ')},
              ${docType.toLowerCase()}_extracted_at = SYSTIMESTAMP,
              updated_at = SYSTIMESTAMP
        WHERE app_users_id = :id`,
      { id, ...binds },
      tx
    );
  }

  /**
   * Data identitas tersimpan. Bagian yang belum pernah diekstrak bernilai null.
   *
   * @returns {Promise<{ktp: object|null, npwp: object|null}>}
   */
  async findIdentity(id) {
    const columns = Object.values(IDENTITY_COLUMNS).flatMap((group) => Object.values(group));
    const result = await this.#db.read(
      `SELECT ${columns.join(', ')}, ktp_extracted_at, npwp_extracted_at
         FROM gry_app_users WHERE app_users_id = :id`,
      { id }
    );
    return BaseRepository.first(result, toIdentity) ?? { ktp: null, npwp: null };
  }

  async updateRole(id, role, tx) {
    await this.#db.write(
      `UPDATE gry_app_users
          SET role = :role, updated_at = SYSTIMESTAMP
        WHERE app_users_id = :id`,
      { id, role },
      tx
    );
    return this.findById(id, tx);
  }

  async setActive(id, isActive, tx) {
    await this.#db.write(
      `UPDATE gry_app_users
          SET is_active = :isActive, updated_at = SYSTIMESTAMP
        WHERE app_users_id = :id`,
      { id, isActive: fromBoolean(isActive) },
      tx
    );
    return this.findById(id, tx);
  }

  async search({ role, isActive, q }, page) {
    const where = ['1 = 1'];
    const binds = {};

    if (role) {
      where.push('role = :role');
      binds.role = role;
    }
    if (isActive !== undefined && isActive !== null) {
      where.push('is_active = :isActive');
      binds.isActive = fromBoolean(isActive);
    }
    if (q) {
      // Pencarian mengabaikan huruf besar-kecil di nama dan email.
      where.push('(UPPER(name) LIKE :q OR email LIKE LOWER(:q))');
      binds.q = `%${String(q).toUpperCase()}%`;
    }

    const clause = where.join(' AND ');

    const total = await this.#db.read(
      `SELECT COUNT(*) AS total FROM gry_app_users WHERE ${clause}`,
      binds
    );

    const rows = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_app_users
        WHERE ${clause}
        ORDER BY created_at DESC, app_users_id DESC
        ${paginationClause()}`,
      { ...binds, ...paginationBinds(page) }
    );

    return {
      items: BaseRepository.all(rows, (row) => toUser(row)),
      total: Number(toCamel(total.rows[0]).total),
    };
  }
}

export default UserRepository;
