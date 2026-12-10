import jwt from 'jsonwebtoken';

import { UnauthorizedError } from '../../errors/index.js';

/**
 * Verifikasi access token yang diterbitkan service auth (Java).
 *
 * Service ini TIDAK menerbitkan token sama sekali. Login, register, refresh,
 * dan logout ada di service auth, di belakang API Gateway (/api/v1/auth/**).
 * Token ditandatangani RS256 dengan private key yang tidak pernah keluar dari
 * service auth; di sini hanya ada public key-nya, jadi bocornya service ini
 * tidak memungkinkan siapa pun membuat token palsu.
 *
 * Isi token: sub (app_users_id), role, iss, aud, iat, exp. Isi token tidak
 * bisa dicabut sebelum kedaluwarsa, jadi data yang bisa berubah -- nama,
 * status aktif, bahkan role -- dibaca ulang dari database oleh middleware
 * authenticate, bukan dipercaya dari token.
 */
class JwtTokenService {
  #publicKey;
  #issuer;
  #audience;

  /**
   * @param {{ publicKey: string, issuer: string, audience: string }} options
   */
  constructor({ publicKey, issuer, audience }) {
    this.#publicKey = publicKey;
    this.#issuer = issuer;
    this.#audience = audience;
  }

  verifyAccessToken(token) {
    let payload;
    try {
      payload = jwt.verify(token, this.#publicKey, {
        // Algoritma dikunci: tanpa ini token "alg: none" atau HS256 yang
        // ditandatangani memakai public key (yang memang publik) bisa lolos.
        algorithms: ['RS256'],
        issuer: this.#issuer,
        audience: this.#audience,
      });
    } catch (error) {
      // Dibedakan supaya klien bisa menanggapi berbeda: kedaluwarsa memicu
      // refresh otomatis, rusak memaksa logout. Tanpa pembedaan ini, klien
      // akan mencoba refresh dengan token rusak berulang kali.
      if (error.name === 'TokenExpiredError') {
        throw new UnauthorizedError('TOKEN_EXPIRED', 'Sesi kamu berakhir. Silakan masuk lagi.');
      }
      throw new UnauthorizedError('TOKEN_INVALID', 'Token tidak valid.');
    }

    // Service auth menulis sub sebagai string ("42"); repository memakai angka.
    const sub = Number(payload.sub);
    if (!Number.isSafeInteger(sub) || sub <= 0) {
      throw new UnauthorizedError('TOKEN_INVALID', 'Token tidak valid.');
    }
    return { ...payload, sub };
  }
}

export default JwtTokenService;
