'use strict';

const rateLimit = require('express-rate-limit');

/** Factory, bukan singleton: tiap aplikasi punya hitungannya sendiri. */
function createRateLimiters() {
  // Rate limit login per email, bukan per IP: pembatasan per IP mudah
  // dilewati dan ikut memblokir pengguna lain di jaringan yang sama.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => String(req.body?.email ?? req.ip).toLowerCase(),
    // express-rate-limit v7 memvalidasi keyGenerator kustom saat start dan
    // menolak kunci yang memuat IP mentah karena IPv6 tidak dinormalkan.
    // Kunci di sini memang bukan IP pada jalur normalnya, jadi validasinya
    // dimatikan untuk limiter ini saja.
    validate: false,
    handler: (req, res) =>
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.',
        },
      }),
  });

  // Simulasi publik tidak menyentuh database, tapi tetap dibatasi supaya
  // tidak dipakai sebagai beban gratis.
  const simulationLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });

  return { loginLimiter, simulationLimiter };
}

module.exports = { createRateLimiters };
