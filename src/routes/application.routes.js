import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { NASABAH } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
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

export { registerApplicationRoutes };
