import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { authorize } from '../middlewares/auth.js';
import { ROLES } from '../constants.js';

const { NASABAH } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerFirebaseRoutes(router, { controllers, middlewares }) {
  const { firebase } = controllers;
  const { requireAuth } = middlewares;

  // Tanpa body: id nasabah diambil dari token BHAP, tidak pernah dari kiriman aplikasi.
  router.post('/firebase/token', requireAuth, authorize(NASABAH), h(firebase.createToken));
}

export { registerFirebaseRoutes };
