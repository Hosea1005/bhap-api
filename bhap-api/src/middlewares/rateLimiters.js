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
      fail(res, 429, 'RATE_LIMITED', 'Terlalu banyak permintaan simulasi. Coba lagi sebentar lagi.'),
  });

  return { simulationLimiter };
}

export { createRateLimiters };
