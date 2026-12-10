import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { ADMIN } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerAuditLogRoutes(router, { controllers, middlewares }) {
  const { auditLog } = controllers;
  const { requireAuth } = middlewares;

  router.get(
    '/audit-logs',
    requireAuth,
    authorize(ADMIN),
    validate({ query: S.searchAuditLogs }),
    h(auditLog.searchAuditLogs)
  );
}

export { registerAuditLogRoutes };
