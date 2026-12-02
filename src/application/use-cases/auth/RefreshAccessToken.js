'use strict';

const { UnauthorizedError, ForbiddenError } = require('../../../domain/errors');

class RefreshAccessToken {
  /**
   * @param {{
   *   users: import('../../../domain/repositories').UserRepository,
   *   tokenService: import('../../ports').TokenService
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

module.exports = RefreshAccessToken;
