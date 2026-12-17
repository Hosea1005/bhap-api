import rateLimit from 'express-rate-limit';

import { fail } from '../presenters/response.js';

/** Factory, bukan singleton: tiap aplikasi punya hitungannya sendiri. */
function createRateLimiters() {
  // Batas percobaan login ada di service auth (Java, LoginAttemptLimiter)
  // dan di API Gateway (limit_req per IP) -- login tidak lagi lewat sini.

  // Simulasi publik tidak menyentuh database, tapi tetap dibatasi supaya
  // tidak dipakai sebagai beban gratis.
  const simulationLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) =>
      fail(res, 429, 'RATE_LIMITED', 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.'),
  });

  // Pemeriksaan dokumen dengan AI oleh NASABAH: tiap panggilan memanggil model
  // berbayar. Dihitung per akun (bukan per IP, karena banyak nasabah bisa
  // berbagi IP operator seluler). STAFF tidak dibatasi di sini.
  const documentAssistLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.user?.role !== 'NASABAH',
    keyGenerator: (req) => `user:${req.user?.appUsersId}`,
    handler: (req, res) =>
      fail(
        res,
        429,
        'RATE_LIMITED',
        'Pemeriksaan dokumen sudah terlalu sering. Coba lagi dalam beberapa menit.'
      ),
  });

  return { simulationLimiter, documentAssistLimiter };
}

export { createRateLimiters };
