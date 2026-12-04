import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import * as S from '../validators/index.js';

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerAuthRoutes(router, { controllers, middlewares }) {
  const { auth } = controllers;
  const { requireAuth, loginLimiter } = middlewares;

  router.post('/auth/register', validate({ body: S.register }), h(auth.register));
  router.post('/auth/login', loginLimiter, validate({ body: S.login }), h(auth.login));
  router.post('/auth/refresh', validate({ body: S.refresh.partial() }), h(auth.refresh));
  router.post('/auth/logout', requireAuth, h(auth.logout));
}

export { registerAuthRoutes };
