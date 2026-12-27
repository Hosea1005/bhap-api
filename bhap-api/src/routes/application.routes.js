import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { NASABAH, STAFF, APPROVER, CREDIT_ADMIN, ADMIN } = ROLES;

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
  // B1: konfirmasi wondr sebelum pengajuan dibuat.
  router.post(
    '/confirmations',
    requireAuth,
    authorize(NASABAH),
    validate({ body: S.requestConfirmation }),
    h(application.requestPreConfirmation)
  );
  router.get(
    '/confirmations/:confirmationId',
    requireAuth,
    authorize(NASABAH),
    validate({ params: S.preConfirmationParams }),
    h(application.preConfirmation)
  );
  router.get(
    '/applications',
    requireAuth,
    authorize(NASABAH, STAFF, APPROVER, CREDIT_ADMIN, ADMIN),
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
  router.post(
    '/applications/:id/confirmations',
    requireAuth,
    authorize(NASABAH),
    validate({ params: S.idParam, body: S.requestConfirmation }),
    h(application.requestConfirmation)
  );
  router.get(
    '/applications/:id/confirmations/:confirmationId',
    requireAuth,
    authorize(NASABAH),
    validate({ params: S.confirmationParams }),
    h(application.confirmation)
  );
}

export { registerApplicationRoutes };
