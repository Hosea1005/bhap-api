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
function registerRateRoutes(router, { controllers, middlewares }) {
  const { rate } = controllers;
  const { requireAuth } = middlewares;

  router.get(
    '/rates',
    authenticateWhen(requireAuth, (query) => query.includeInactive === 'true'),
    validate({ query: S.listRates }),
    h(rate.listRates)
  );
  router.get('/rates/:id', validate({ params: S.idParam }), h(rate.getRate));
  router.post(
    '/rates',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createRate }),
    h(rate.createRate)
  );
  router.patch(
    '/rates/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateRate }),
    h(rate.updateRate)
  );
}

export { registerRateRoutes };
