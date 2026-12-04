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
function registerUserRoutes(router, { controllers, middlewares }) {
  const { user } = controllers;
  const { requireAuth } = middlewares;

  router.get('/users/me', requireAuth, h(user.me));
  router.patch('/users/me', requireAuth, validate({ body: S.updateProfile }), h(user.updateMe));
  router.patch(
    '/users/me/password',
    requireAuth,
    validate({ body: S.changePassword }),
    h(user.changePassword)
  );
  router.get(
    '/users',
    requireAuth,
    authorize(ADMIN),
    validate({ query: S.listUsers }),
    h(user.listUsers)
  );
  router.patch(
    '/users/:id/status',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.setUserStatus }),
    h(user.setUserStatus)
  );
  router.post(
    '/users',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createUser }),
    h(user.createUser)
  );
  router.patch(
    '/users/:id/role',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.setUserRole }),
    h(user.setUserRole)
  );
}

export { registerUserRoutes };
