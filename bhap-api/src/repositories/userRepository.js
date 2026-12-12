import BaseRepository from '../database/BaseRepository.js';
import { plain, toBoolean } from '../database/mapper.js';
import { AppUser } from '../database/models/index.js';
import User from '../models/User.js';
import pii from '../database/pii.js';

// data_consent_at dan branches_id ditambahkan auth/sql/01-users-handoff.sql.
const ATTRIBUTES = [
  'appUsersId', 'name', 'email', 'role', 'phone', 'isActive', 'createdAt', 'updatedAt',
  'dataConsentAt', 'branchesId',
];

function toUser(row) {
  const r = plain(row);
  return new User({
    appUsersId: r.appUsersId,
    // Nama, email, dan HP ditulis terenkripsi oleh service auth.
    name: pii().decrypt(r.name),
    email: pii().decrypt(r.email),
    role: r.role,
    // Ditulis terenkripsi oleh service auth (format FieldCipher yang sama).
    phone: pii().decrypt(r.phone ?? null),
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
 * Jangan tambahkan create/update/destroy di sini. Data milik bhap-api tentang
 * seorang user (mis. identitas KTP/NPWP) disimpan di tabel bhap-api sendiri,
 * lihat applicantIdentityRepository.js.
 */
class UserRepository {
  #db = new BaseRepository();

  async findById(id, tx) {
    const row = await this.#db.run(() =>
      AppUser.findByPk(id, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toUser(row) : null;
  }
}

export default UserRepository;
