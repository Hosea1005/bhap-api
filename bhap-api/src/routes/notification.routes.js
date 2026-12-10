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
function registerNotificationRoutes(router, { controllers, middlewares }) {
  const { notification } = controllers;
  const { requireAuth } = middlewares;

  router.get(
    '/notifications',
    requireAuth,
    authorize(NASABAH),
    validate({ query: S.listNotifications }),
    h(notification.listNotifications)
  );
  // Path tetap sebelum /notifications/:id/... supaya tidak tertukar.
  router.get('/notifications/unread-count', requireAuth, authorize(NASABAH), h(notification.unreadCount));
  router.patch('/notifications/read-all', requireAuth, authorize(NASABAH), h(notification.markAllRead));
  router.patch(
    '/notifications/:id/read',
    requireAuth,
    authorize(NASABAH),
    validate({ params: S.idParam }),
    h(notification.markRead)
  );
}

export { registerNotificationRoutes };
