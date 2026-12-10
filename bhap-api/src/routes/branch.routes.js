import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize, authenticateWhen } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { ADMIN } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerBranchRoutes(router, { controllers, middlewares }) {
  const { branch } = controllers;
  const { requireAuth } = middlewares;

  // D1 publik; token ADMIN diperlukan hanya untuk includeInactive=true.
  router.get(
    '/branches',
    authenticateWhen(requireAuth, (query) => query.includeInactive === 'true'),
    validate({ query: S.listBranches }),
    h(branch.listBranches)
  );
  router.post(
    '/branches',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createBranch }),
    h(branch.createBranch)
  );
  router.patch(
    '/branches/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateBranch }),
    h(branch.updateBranch)
  );
}

export { registerBranchRoutes };
