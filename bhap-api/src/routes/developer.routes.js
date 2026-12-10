import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize, authenticateWhen } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { ADMIN, STAFF } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerDeveloperRoutes(router, { controllers, middlewares }) {
  const { developer } = controllers;
  const { requireAuth } = middlewares;

  // E1: publik mendapat {developersId, name, propertyCount} untuk filter
  // katalog. Dengan token STAFF/ADMIN, data lengkap + meta.
  router.get(
    '/developers',
    authenticateWhen(requireAuth, () => true),
    validate({ query: S.pagination }),
    h(developer.listDevelopers)
  );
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

export { registerDeveloperRoutes };
