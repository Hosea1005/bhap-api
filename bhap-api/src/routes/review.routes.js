import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { STAFF, APPROVER, CREDIT_ADMIN, ADMIN } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerReviewRoutes(router, { controllers, middlewares }) {
  const { review } = controllers;
  const { requireAuth } = middlewares;

  router.post(
    '/applications/:id/score',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.idParam }),
    h(review.runScoring)
  );
  router.get(
    '/applications/:id/score',
    requireAuth,
    validate({ params: S.idParam }),
    h(review.getScore)
  );

  // Prediksi peluang disetujui untuk nasabah setelah form dikirim. Terbuka
  // untuk pemilik, STAFF, dan ADMIN; ScoringService.predictApplication
  // memanggil application.assertVisibleTo(actor) dan menyembunyikan angka
  // skor dari nasabah.
  router.get(
    '/applications/:id/prediction',
    requireAuth,
    validate({ params: S.idParam, query: S.prediction }),
    h(review.predict)
  );

  // Petugas dan ADMIN saja. Narasinya menyebut angka skor dan poin tiap
  // komponen, padahal nasabah sengaja hanya melihat tier dan DSR (K2, I3).
  // Nasabah memakai GET .../prediction (I6) yang memang ditulis untuknya.
  router.get(
    '/applications/:id/score/explain',
    requireAuth,
    authorize(STAFF, APPROVER, CREDIT_ADMIN, ADMIN),
    validate({ params: S.idParam }),
    h(review.explainScore)
  );

  // L1, analis. ADMIN sengaja TIDAK diizinkan memutus. gry_cek_validasi
  // aturan 9 mensyaratkan role pemberi keputusan sama dengan actor_role
  // barisnya; kalau ADMIN diizinkan, view validasi melaporkannya.
  router.post(
    '/applications/:id/decision',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.idParam, body: S.decide }),
    h(review.decide)
  );

  // L3, pemutus kredit: keputusan akhir atas rekomendasi analis.
  router.post(
    '/applications/:id/approval',
    requireAuth,
    authorize(APPROVER),
    validate({ params: S.idParam, body: S.approverDecision }),
    h(review.approve)
  );

  // Draft saja -- staf tetap yang mengirim lewat POST .../decision di atas.
  // STAFF-only sama seperti decide, karena notes ini memang teks keputusan.
  router.post(
    '/applications/:id/decision/draft-notes',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.idParam, body: S.draftNotes }),
    h(review.draftDecisionNotes)
  );
}

export { registerReviewRoutes };
