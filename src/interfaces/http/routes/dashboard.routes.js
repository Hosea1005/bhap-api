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
function registerDashboardRoutes(router, { controllers, middlewares }) {
  const { dashboard } = controllers;
  const { requireAuth } = middlewares;

  router.get(
    '/dashboard/summary',
    requireAuth,
    authorize(STAFF, ADMIN),
    validate({ query: S.dashboardPeriod }),
    h(dashboard.summary)
  );
  router.get('/dashboard/by-city', requireAuth, authorize(STAFF, ADMIN), h(dashboard.byCity));
  router.get('/dashboard/pipeline', requireAuth, authorize(STAFF, ADMIN), h(dashboard.pipeline));
}

module.exports = { registerDashboardRoutes };
