'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
const { validate } = require('../middlewares/validate');
const { authorize } = require('../middlewares/auth');
const S = require('../validators');
const { ROLES } = require('../../../domain/constants');

const { STAFF } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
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

  // ADMIN sengaja TIDAK diizinkan memutus. gry_cek_validasi aturan 9
  // mensyaratkan pemutus ber-peran STAFF; kalau ADMIN diizinkan, view
  // validasi akan melaporkan barisnya sebagai bermasalah.
  router.post(
    '/applications/:id/decision',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.idParam, body: S.decide }),
    h(review.decide)
  );
}

module.exports = { registerReviewRoutes };
