'use strict';

const { UnauthorizedError, ForbiddenError } = require('../../../domain/errors');

/**
 * Autentikasi dan otorisasi.
 *
 * Aturan yang mengikat seluruh aplikasi: `role` dan `sub` HANYA dibaca dari
 * token, tidak pernah dari body, query, maupun header lain. Kalau klien bisa
 * mengirim appUsersId lalu server mempercayainya, nasabah mana pun bisa
 * membaca pengajuan orang lain hanya dengan mengganti satu angka. Ini
 * kerentanan yang paling sering muncul di API seperti ini, dan paling murah
 * dicegah di satu tempat.
 */

/**
 * @param {{tokenService: import('../../../application/ports').TokenService,
 *          users: import('../../../domain/repositories').UserRepository}} deps
 */
function authenticate({ tokenService, users }) {
  return async function authenticateMiddleware(req, res, next) {
    try {
      const header = req.headers.authorization ?? '';
      const [scheme, token] = header.split(' ');

      if (!token || scheme.toLowerCase() !== 'bearer') {
        throw new UnauthorizedError('TOKEN_MISSING', 'Header Authorization tidak ada.');
      }

      const payload = tokenService.verifyAccessToken(token);

      // Pengguna dibaca ulang dari database, tidak dipercaya dari isi token.
      // Peran bisa berubah dan akun bisa dinonaktifkan setelah token terbit,
      // dan token yang sudah terbit tidak bisa dicabut sebelum kedaluwarsa.
      const user = await users.findById(payload.sub);
      if (!user) {
        throw new UnauthorizedError('TOKEN_INVALID', 'Pengguna tidak ditemukan.');
      }
      if (!user.isActive) {
        throw new ForbiddenError('ROLE_FORBIDDEN', 'Akun Anda sedang tidak aktif.');
      }

      req.user = user;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

/** @param {...string} allowed peran yang boleh mengakses */
function authorize(...allowed) {
  function authorizeMiddleware(req, res, next) {
    if (!req.user) {
      return next(new UnauthorizedError('TOKEN_MISSING', 'Endpoint ini memerlukan login.'));
    }
    if (!allowed.includes(req.user.role)) {
      return next(
        new ForbiddenError('ROLE_FORBIDDEN', 'Peran Anda tidak berhak mengakses endpoint ini.')
      );
    }
    return next();
  }

  authorizeMiddleware.roles = allowed;
  return authorizeMiddleware;
}

module.exports = { authenticate, authorize };
