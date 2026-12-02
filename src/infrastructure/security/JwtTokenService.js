'use strict';

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const { TokenService } = require('../../application/ports');
const { UnauthorizedError } = require('../../domain/errors');

/**
 * Access token berumur pendek, refresh token berumur panjang.
 *
 * Payload access token sengaja tipis: sub, role, email. Isi token tidak bisa
 * dicabut sebelum kedaluwarsa, jadi setiap data yang bisa berubah -- nama,
 * nomor telepon, status aktif -- harus diambil dari GET /users/me, bukan
 * dibaca dari token.
 *
 * Batas yang diketahui dan disengaja: refresh token tidak disimpan di
 * database, sehingga logout tidak benar-benar mencabutnya. Pencabutan sejati
 * butuh tabel daftar token yang tidak ada di sebelas tabel schema ini.
 * Dinyatakan di sini supaya tidak ditemukan sebagai kejutan saat demo.
 */
class JwtTokenService extends TokenService {
  #secret;
  #accessTtl;
  #refreshTtl;
  #issuer;

  constructor({ secret, accessTtl, refreshTtl, issuer }) {
    super();
    this.#secret = secret;
    this.#accessTtl = accessTtl;
    this.#refreshTtl = refreshTtl;
    this.#issuer = issuer;
  }

  issueAccessToken(user) {
    const payload = {
      sub: user.appUsersId,
      role: user.role,
      email: user.email,
    };
    const token = jwt.sign(payload, this.#secret, {
      algorithm: 'HS256',
      expiresIn: this.#accessTtl,
      issuer: this.#issuer,
    });
    return { token, expiresIn: this.#ttlSeconds(token) };
  }

  issueRefreshToken(user) {
    const payload = {
      sub: user.appUsersId,
      // jti disiapkan untuk pencabutan per token begitu tabel daftar token ada.
      jti: crypto.randomUUID(),
      typ: 'refresh',
    };
    const token = jwt.sign(payload, this.#secret, {
      algorithm: 'HS256',
      expiresIn: this.#refreshTtl,
      issuer: this.#issuer,
    });
    return { token, expiresIn: this.#ttlSeconds(token) };
  }

  verifyAccessToken(token) {
    const payload = this.#verify(token);
    if (payload.typ === 'refresh') {
      // Refresh token tidak boleh dipakai sebagai Bearer. Tanpa pemeriksaan
      // ini, token berumur 30 hari bisa dipakai untuk memanggil seluruh API.
      throw new UnauthorizedError('TOKEN_INVALID', 'Token yang dikirim bukan access token.');
    }
    return payload;
  }

  verifyRefreshToken(token) {
    const payload = this.#verify(token);
    if (payload.typ !== 'refresh') {
      throw new UnauthorizedError('TOKEN_INVALID', 'Token yang dikirim bukan refresh token.');
    }
    return payload;
  }

  #verify(token) {
    try {
      return jwt.verify(token, this.#secret, {
        algorithms: ['HS256'],
        issuer: this.#issuer,
      });
    } catch (error) {
      // Dibedakan supaya klien bisa menanggapi berbeda: kedaluwarsa memicu
      // refresh otomatis, rusak memaksa logout. Tanpa pembedaan ini, klien
      // akan mencoba refresh dengan token rusak berulang kali.
      if (error.name === 'TokenExpiredError') {
        throw new UnauthorizedError('TOKEN_EXPIRED', 'Sesi Anda sudah berakhir.');
      }
      throw new UnauthorizedError('TOKEN_INVALID', 'Token tidak valid.');
    }
  }

  #ttlSeconds(token) {
    const { exp, iat } = jwt.decode(token);
    return exp - iat;
  }
}

module.exports = JwtTokenService;
