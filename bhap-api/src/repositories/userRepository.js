import BaseRepository from '../database/BaseRepository.js';
import { toCamel, toBoolean } from '../database/mapper.js';
import User from '../models/User.js';

// data_consent_at dan branches_id ditambahkan auth/sql/01-users-handoff.sql.
const COLUMNS = `app_users_id, name, email, role, phone, is_active, created_at, updated_at,
  data_consent_at, branches_id`;

function toUser(row) {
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
    dataConsentAt: r.dataConsentAt ?? null,
    branchesId: r.branchesId ?? null,
  });
}

/**
 * Akses BACA-SAJA ke gry_app_users.
 *
 * Tabel ini milik service auth (Java): hanya auth yang membuat akun, mengubah
 * profil, password, peran, dan status aktif (/api/v1/users/**). bhap-api
 * membacanya untuk dua hal saja:
 *   - middleware autentikasi: peran dan status aktif terkini setiap request;
 *   - data pemohon (nama, email) di alur pengajuan.
 *
 * Jangan tambahkan INSERT/UPDATE/DELETE di sini. Data milik bhap-api tentang
 * seorang user (mis. identitas KTP/NPWP) disimpan di tabel bhap-api sendiri,
 * lihat applicantIdentityRepository.js.
 */
class UserRepository {
  #db = new BaseRepository();

  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_app_users WHERE app_users_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toUser);
  }
}

export default UserRepository;
