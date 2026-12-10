import { UnauthorizedError, ForbiddenError } from '../errors/index.js';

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
 * @param {{tokenService: import('../integrations/security/JwtTokenService.js').default,
 *          users: import('../repositories/userRepository.js').default}} deps
 */
function authenticate({ tokenService, users }) {
  return async function authenticateMiddleware(req, res, next) {
    try {
      const header = req.headers.authorization ?? '';
      const [scheme, token] = header.split(' ');

      if (!token || scheme.toLowerCase() !== 'bearer') {
        throw new UnauthorizedError('TOKEN_MISSING', 'Sesi kamu berakhir. Silakan masuk lagi.');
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
        throw new UnauthorizedError('TOKEN_INVALID', 'Sesi kamu berakhir. Silakan masuk lagi.');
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
      return next(new UnauthorizedError('TOKEN_MISSING', 'Sesi kamu berakhir. Silakan masuk lagi.'));
    }
    if (!allowed.includes(req.user.role)) {
      return next(
        new ForbiddenError('ROLE_FORBIDDEN', 'Peranmu tidak berhak melakukan aksi ini.')
      );
    }
    return next();
  }

  authorizeMiddleware.roles = allowed;
  return authorizeMiddleware;
}

/**
 * Untuk route publik yang punya parameter khusus ADMIN. Token hanya diperiksa
 * kalau parameter itu diminta DAN header Authorization dikirim, sehingga
 * permintaan publik biasa tidak berubah perilakunya. Token yang rusak atau
 * kedaluwarsa tetap 401 supaya klien ADMIN tahu harus refresh.
 *
 * @param {import('express').RequestHandler} requireAuth
 * @param {(query: Record<string, unknown>) => boolean} isNeeded
 */
function authenticateWhen(requireAuth, isNeeded) {
  function optionalAuthMiddleware(req, res, next) {
    if (!req.headers.authorization || !isNeeded(req.query)) return next();
    return requireAuth(req, res, next);
  }

  // Dibaca penyusun dokumen OpenAPI.
  optionalAuthMiddleware.optionalAuth = true;
  return optionalAuthMiddleware;
}

export { authenticate, authorize, authenticateWhen };
