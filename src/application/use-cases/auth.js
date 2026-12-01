'use strict';

const { ROLES } = require('../../domain/constants');
const User = require('../../domain/entities/User');
const {
  ConflictError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} = require('../../domain/errors');

/**
 * Use case autentikasi.
 *
 * Setiap kelas menerima dependensinya lewat constructor dan tidak pernah
 * memanggil `require` pada Oracle, Express, maupun env. Itu yang membuatnya
 * bisa diuji dengan objek tiruan: `new LoginUser({ users: fakeRepo, ... })`
 * berjalan tanpa database menyala.
 */

class RegisterUser {
  /**
   * @param {{
   *   users: import('../../domain/ports').UserRepository,
   *   passwordHasher: import('../../domain/ports').PasswordHasher
   * }} deps
   */
  constructor({ users, passwordHasher }) {
    this.users = users;
    this.passwordHasher = passwordHasher;
  }

  async execute({ name, email, password, phone }) {
    const normalized = User.normalizeEmail(email);

    const existing = await this.users.findByEmail(normalized);
    if (existing) {
      throw new ConflictError('DUPLICATE', 'Email tersebut sudah terdaftar.');
    }

    const passwordHash = await this.passwordHasher.hash(password);

    // role tidak pernah diambil dari input. Pendaftaran mandiri selalu
    // menghasilkan NASABAH; STAFF dan ADMIN dibuat oleh ADMIN atau lewat seed.
    return this.users.create({
      name,
      email: normalized,
      passwordHash,
      role: ROLES.NASABAH,
      phone,
    });
  }
}

class LoginUser {
  /**
   * @param {{
   *   users: import('../../domain/ports').UserRepository,
   *   passwordHasher: import('../../domain/ports').PasswordHasher,
   *   tokenService: import('../../domain/ports').TokenService
   * }} deps
   */
  constructor({ users, passwordHasher, tokenService }) {
    this.users = users;
    this.passwordHasher = passwordHasher;
    this.tokenService = tokenService;
  }

  async execute({ email, password }) {
    const user = await this.users.findByEmail(email);

    // Satu pesan yang sama untuk email tidak ada maupun password salah. Pesan
    // berbeda membuat endpoint ini bisa dipakai menguji email mana yang
    // terdaftar. Perbandingan tetap dijalankan walau pengguna tidak ada,
    // supaya waktu responsnya juga tidak membocorkan jawabannya.
    const matches = await this.passwordHasher.compare(password, user?.passwordHash);
    if (!user || !matches) {
      throw new UnauthorizedError('CREDENTIALS_INVALID', 'Email atau password salah.');
    }

    // Tanpa pemeriksaan ini, menonaktifkan pengguna tidak berefek apa pun pada
    // orang yang sudah tahu passwordnya.
    if (!user.isActive) {
      throw new ForbiddenError('ROLE_FORBIDDEN', 'Akun Anda sedang tidak aktif.');
    }

    const access = this.tokenService.issueAccessToken(user);
    const refresh = this.tokenService.issueRefreshToken(user);

    return {
      accessToken: access.token,
      refreshToken: refresh.token,
      expiresIn: access.expiresIn,
      // Disertakan supaya klien tidak perlu memanggil /users/me segera setelah
      // login -- satu round-trip yang terasa di koneksi mobile.
      user: user.toJSON(),
    };
  }
}

class RefreshAccessToken {
  /**
   * @param {{
   *   users: import('../../domain/ports').UserRepository,
   *   tokenService: import('../../domain/ports').TokenService
   * }} deps
   */
  constructor({ users, tokenService }) {
    this.users = users;
    this.tokenService = tokenService;
  }

  async execute({ refreshToken }) {
    const payload = this.tokenService.verifyRefreshToken(refreshToken);

    // Pengguna dibaca ulang dari database, bukan dipercaya dari isi token.
    // Peran bisa berubah dan akun bisa dinonaktifkan selama 30 hari masa
    // berlaku refresh token.
    const user = await this.users.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedError('TOKEN_INVALID', 'Pengguna tidak ditemukan.');
    }
    if (!user.isActive) {
      throw new ForbiddenError('ROLE_FORBIDDEN', 'Akun Anda sedang tidak aktif.');
    }

    const access = this.tokenService.issueAccessToken(user);
    return { accessToken: access.token, expiresIn: access.expiresIn };
  }
}

class GetCurrentUser {
  /**
   * @param {{
   *   users: import('../../domain/ports').UserRepository
   * }} deps
   */
  constructor({ users }) {
    this.users = users;
  }

  async execute({ appUsersId }) {
    const user = await this.users.findById(appUsersId);
    if (!user) throw new NotFoundError('Pengguna tidak ditemukan.');
    return user;
  }
}

class ChangePassword {
  /**
   * @param {{
   *   users: import('../../domain/ports').UserRepository,
   *   passwordHasher: import('../../domain/ports').PasswordHasher
   * }} deps
   */
  constructor({ users, passwordHasher }) {
    this.users = users;
    this.passwordHasher = passwordHasher;
  }

  async execute({ appUsersId, currentPassword, newPassword }) {
    const user = await this.users.findById(appUsersId);
    if (!user) throw new NotFoundError('Pengguna tidak ditemukan.');

    // findById sengaja tidak membawa password_hash supaya hash tidak beredar
    // di jalur baca biasa. Di sini hash memang dibutuhkan, jadi barisnya
    // dibaca sekali lagi lewat findByEmail yang memang membawanya.
    const withHash = await this.users.findByEmail(user.email);

    // Password lama tetap wajib meski pemanggil sudah memegang token yang sah:
    // token yang dicuri tidak boleh cukup untuk mengambil alih akun secara
    // permanen.
    const matches = await this.passwordHasher.compare(currentPassword, withHash?.passwordHash);
    if (!matches) {
      throw new ValidationError('Password lama tidak cocok.', [
        { field: 'currentPassword', issue: 'mismatch' },
      ]);
    }

    const passwordHash = await this.passwordHasher.hash(newPassword);
    await this.users.updatePassword(appUsersId, passwordHash);
  }
}

module.exports = {
  RegisterUser,
  LoginUser,
  RefreshAccessToken,
  GetCurrentUser,
  ChangePassword,
};
