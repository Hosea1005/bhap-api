'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
const { validate } = require('../middlewares/validate');
const { authorize } = require('../middlewares/auth');
const S = require('../validators');
const { ROLES } = require('../../../domain/constants');

const { ADMIN } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
 */
function registerPropertyRoutes(router, { controllers, middlewares }) {
  const { property } = controllers;
  const { requireAuth } = middlewares;

  router.get('/properties', validate({ query: S.searchProperties }), h(property.searchProperties));
  router.get('/properties/:id', validate({ params: S.idParam }), h(property.getProperty));
  router.post(
    '/properties',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createProperty }),
    h(property.createProperty)
  );
  router.patch(
    '/properties/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateProperty }),
    h(property.updateProperty)
  );
  router.patch(
    '/properties/:id/status',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.setPropertyStatus }),
    h(property.setPropertyStatus)
  );
  router.delete(
    '/properties/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam }),
    h(property.deleteProperty)
  );
}

module.exports = { registerPropertyRoutes };
