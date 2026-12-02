'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
const { validate } = require('../middlewares/validate');
const S = require('../validators');

/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
 */
function registerAuthRoutes(router, { controllers, middlewares }) {
  const { auth } = controllers;
  const { requireAuth, loginLimiter } = middlewares;

  router.post('/auth/register', validate({ body: S.register }), h(auth.register));
  router.post('/auth/login', loginLimiter, validate({ body: S.login }), h(auth.login));
  router.post('/auth/refresh', validate({ body: S.refresh.partial() }), h(auth.refresh));
  router.post('/auth/logout', requireAuth, h(auth.logout));
}

module.exports = { registerAuthRoutes };
