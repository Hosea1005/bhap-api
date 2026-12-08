import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize, authenticateWhen } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES, ADMIN_ONLY_PROPERTY_STATUSES } from '../constants.js';

const { ADMIN } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerPropertyRoutes(router, { controllers, middlewares }) {
  const { property } = controllers;
  const { requireAuth } = middlewares;

  router.get(
    '/properties',
    authenticateWhen(requireAuth, (query) =>
      ADMIN_ONLY_PROPERTY_STATUSES.includes(String(query.status))
    ),
    validate({ query: S.searchProperties }),
    h(property.searchProperties)
  );
  router.get('/properties/:id', validate({ params: S.idParam }), h(property.getProperty));
  router.post(
    '/properties',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createProperty }),
    h(property.createProperty)
  );
  router.patch(
    '/properties/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateProperty }),
    h(property.updateProperty)
  );
  router.patch(
    '/properties/:id/status',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.setPropertyStatus }),
    h(property.setPropertyStatus)
  );
  router.delete(
    '/properties/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam }),
    h(property.deleteProperty)
  );
}

export { registerPropertyRoutes };
