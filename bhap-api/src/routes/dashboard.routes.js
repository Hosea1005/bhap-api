import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { ADMIN, STAFF, APPROVER, CREDIT_ADMIN } = ROLES;
// O1, O2, O4: semua petugas (dibatasi cabangnya di DashboardService) dan ADMIN.
const OFFICERS = [STAFF, APPROVER, CREDIT_ADMIN, ADMIN];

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
    authorize(...OFFICERS),
    validate({ query: S.dashboardPeriod }),
    h(dashboard.summary)
  );
  router.get('/dashboard/by-city', requireAuth, authorize(...OFFICERS), h(dashboard.byCity));
  router.get('/dashboard/by-branch', requireAuth, authorize(...OFFICERS), h(dashboard.byBranch));
  router.get('/dashboard/attention', requireAuth, authorize(ADMIN), h(dashboard.attention));
  router.get('/dashboard/pipeline', requireAuth, authorize(STAFF, ADMIN), h(dashboard.pipeline));
}

export { registerDashboardRoutes };
