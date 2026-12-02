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
function registerRateRoutes(router, { controllers, middlewares }) {
  const { rate } = controllers;
  const { requireAuth } = middlewares;

  router.get('/rates', validate({ query: S.listRates }), h(rate.listRates));
  router.get('/rates/:id', validate({ params: S.idParam }), h(rate.getRate));
  router.post(
    '/rates',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createRate }),
    h(rate.createRate)
  );
  router.patch(
    '/rates/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateRate }),
    h(rate.updateRate)
  );
}

module.exports = { registerRateRoutes };
