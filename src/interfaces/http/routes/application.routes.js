'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
const { validate } = require('../middlewares/validate');
const { authorize } = require('../middlewares/auth');
const S = require('../validators');
const { ROLES } = require('../../../domain/constants');

const { NASABAH } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
 */
function registerApplicationRoutes(router, { controllers, middlewares }) {
  const { application } = controllers;
  const { requireAuth } = middlewares;

  router.post(
    '/applications',
    requireAuth,
    authorize(NASABAH),
    validate({ body: S.createApplication }),
    h(application.create)
  );
  router.get(
    '/applications',
    requireAuth,
    validate({ query: S.searchApplications }),
    h(application.search)
  );
  router.get(
    '/applications/:id',
    requireAuth,
    validate({ params: S.idParam }),
    h(application.detail)
  );
  router.get(
    '/applications/:id/timeline',
    requireAuth,
    validate({ params: S.idParam }),
    h(application.timeline)
  );
}

module.exports = { registerApplicationRoutes };
