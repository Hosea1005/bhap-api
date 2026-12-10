import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { ADMIN, STAFF } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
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
  router.get('/dashboard/by-branch', requireAuth, authorize(STAFF, ADMIN), h(dashboard.byBranch));
  router.get('/dashboard/attention', requireAuth, authorize(ADMIN), h(dashboard.attention));
  router.get('/dashboard/pipeline', requireAuth, authorize(STAFF, ADMIN), h(dashboard.pipeline));
}

export { registerDashboardRoutes };
