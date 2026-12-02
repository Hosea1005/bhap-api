'use strict';

const { UnauthorizedError, ForbiddenError } = require('../../../domain/errors');

class LoginUser {
  /**
   * @param {{
   *   users: import('../../../domain/repositories').UserRepository,
   *   passwordHasher: import('../../ports').PasswordHasher,
   *   tokenService: import('../../ports').TokenService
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

module.exports = LoginUser;
