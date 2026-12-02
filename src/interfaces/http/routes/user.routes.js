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

module.exports = { registerUserRoutes };
