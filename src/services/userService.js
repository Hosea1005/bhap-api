import { NotFoundError, BusinessRuleError, ConflictError } from '../errors/index.js';
import User from '../models/User.js';
import { ROLES } from '../constants.js';

class UserService {
  /**
   * @param {{
   *   users: import('../repositories/userRepository.js').default,
   *   passwordHasher: import('../integrations/security/BcryptPasswordHasher.js').default,
   *   applications: import('../repositories/applicationRepository.js').default
   * }} deps
   */
  constructor({ users, passwordHasher, applications }) {
    this.users = users;
    this.passwordHasher = passwordHasher;
    this.applications = applications;
  }

  /**
   * Hanya name dan phone. Email adalah kunci login dan peran adalah batas
   * keamanan, jadi keduanya tidak disediakan di sini.
   *
   * Field lain yang ikut terkirim diabaikan, bukan ditolak: klien lama yang
   * masih mengirim field usang tetap jalan.
   */
  async updateMyProfile({ appUsersId, name, phone }) {
    const updated = await this.users.updateProfile(appUsersId, { name, phone });
    if (!updated) throw new NotFoundError('Pengguna tidak ditemukan.');
    return updated;
  }

  async listUsers({ role, isActive, q, page }) {
    return this.users.search({ role, isActive, q }, page);
  }

  async setUserStatus({ actorId, targetId, isActive }) {
    // ADMIN tidak boleh menonaktifkan dirinya sendiri. Kalau hanya ada satu
    // ADMIN, sistem jadi tidak punya administrator dan hanya bisa diperbaiki
    // lewat SQL langsung ke database.
    if (Number(actorId) === Number(targetId) && !isActive) {
      throw new BusinessRuleError('Anda tidak bisa menonaktifkan akun Anda sendiri.');
    }

    const target = await this.users.findById(targetId);
    if (!target) throw new NotFoundError('Pengguna tidak ditemukan.');

    return this.users.setActive(targetId, isActive);
  }

  /**
 * Akun yang dibuat ADMIN, termasuk STAFF dan ADMIN lain. Berbeda dari
 * pendaftaran mandiri, di sini peran memang diterima dari input -- route-nya
 * hanya terbuka untuk ADMIN.
 */
  async createUser({ name, email, password, phone, role }) {
    const normalized = User.normalizeEmail(email);

    if (await this.users.findByEmail(normalized)) {
      throw new ConflictError('DUPLICATE', 'Email tersebut sudah terdaftar.');
    }

    const passwordHash = await this.passwordHasher.hash(password);
    return this.users.create({ name, email: normalized, passwordHash, role, phone });
  }

  /**
 * Mengubah peran akun. Berlaku pada request berikutnya, karena middleware
 * autentikasi membaca peran dari database, bukan dari token.
 */
  async changeUserRole({ actorId, targetId, role }) {
    // Alasan yang sama dengan menonaktifkan diri sendiri: ADMIN terakhir yang
    // menurunkan perannya hanya bisa dipulihkan lewat SQL.
    if (Number(actorId) === Number(targetId)) {
      throw new BusinessRuleError('Anda tidak bisa mengubah peran akun Anda sendiri.');
    }

    const target = await this.users.findById(targetId);
    if (!target) throw new NotFoundError('Pengguna tidak ditemukan.');
    if (target.role === role) return target;

    // Pemohon yang menjadi STAFF bisa memutus pengajuannya sendiri, dan
    // gry_cek_validasi aturan 8 mensyaratkan pemohon tetap NASABAH.
    if (target.role === ROLES.NASABAH) {
      const { total } = await this.applications.search(
        { appUsersId: targetId },
        { page: 1, pageSize: 1 }
      );
      if (total > 0) {
        throw new BusinessRuleError(
          'Nasabah yang sudah punya pengajuan tidak bisa diubah perannya. Buat akun terpisah.',
          { applications: total }
        );
      }
    }

    return this.users.updateRole(targetId, role);
  }
}

export default UserService;
