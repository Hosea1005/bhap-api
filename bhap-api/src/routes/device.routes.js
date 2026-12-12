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
function registerDeviceRoutes(router, { controllers, middlewares }) {
  const { device } = controllers;
  const { requireAuth } = middlewares;

  router.post(
    '/devices',
    requireAuth,
    authorize(NASABAH),
    validate({ body: S.registerDevice }),
    h(device.registerDevice)
  );

  // Dipanggil saat logout supaya HP yang sudah keluar tidak menerima push.
  router.delete(
    '/devices/:pushToken',
    requireAuth,
    authorize(NASABAH),
    validate({ params: S.deviceTokenParams }),
    h(device.unregisterDevice)
  );
}

export { registerDeviceRoutes };
