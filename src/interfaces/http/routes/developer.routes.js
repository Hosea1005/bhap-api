'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
const { validate } = require('../middlewares/validate');
const { authorize } = require('../middlewares/auth');
const S = require('../validators');
const { ROLES } = require('../../../domain/constants');

const { ADMIN, STAFF } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
 */
function registerDeveloperRoutes(router, { controllers, middlewares }) {
  const { developer } = controllers;
  const { requireAuth } = middlewares;

  // Daftar developer tidak publik: informasi mitra bank bukan konsumsi umum.
  // Nasabah melihat nama developer di dalam detail properti.
  router.get('/developers', requireAuth, authorize(STAFF, ADMIN), h(developer.listDevelopers));
  router.get(
    '/developers/:id',
    requireAuth,
    authorize(STAFF, ADMIN),
    validate({ params: S.idParam }),
    h(developer.getDeveloper)
  );
  router.post(
    '/developers',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createDeveloper }),
    h(developer.createDeveloper)
  );
  router.patch(
    '/developers/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateDeveloper }),
    h(developer.updateDeveloper)
  );
}

module.exports = { registerDeveloperRoutes };
