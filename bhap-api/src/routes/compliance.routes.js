import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { STAFF } = ROLES;

/**
 * Pemeriksaan kepatuhan/identitas tambahan: verifikasi NIK ke Dukcapil, cek
 * riwayat kredit ke biro kredit berlisensi. Keduanya STAFF-only, keduanya
 * hanya memberi saran -- tidak ada endpoint lain yang berubah perilakunya
 * kalau ini tidak dikonfigurasi (503 IDENTITY_VERIFICATION_UNAVAILABLE /
 * CREDIT_BUREAU_UNAVAILABLE), lihat README bagian "Verifikasi identitas
 * (Dukcapil)" dan "Cek riwayat kredit (SLIK/biro kredit)".
 *
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerComplianceRoutes(router, { controllers, middlewares }) {
  const { compliance } = controllers;
  const { requireAuth } = middlewares;

  router.post(
    '/applications/:id/identity-check',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.idParam, body: S.verifyIdentity }),
    h(compliance.verifyIdentity)
  );

  router.post(
    '/applications/:id/credit-bureau-check',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.idParam, body: S.checkCreditBureau }),
    h(compliance.checkCreditBureau)
  );
}

export { registerComplianceRoutes };
