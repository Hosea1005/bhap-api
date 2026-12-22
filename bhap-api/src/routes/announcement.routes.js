import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize, authenticateWhen } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { ADMIN } = ROLES;

/**
 * Pengumuman (Cloud Firestore). Aplikasi sebaiknya membaca koleksi
 * `announcements` langsung dari Firestore supaya real-time; GET di sini untuk
 * klien tanpa Firebase SDK dan untuk panel admin.
 *
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerAnnouncementRoutes(router, { controllers, middlewares }) {
  const { announcement } = controllers;
  const { requireAuth } = middlewares;

  // Publik; token ADMIN (opsional) + includeInactive=true menampilkan semua.
  router.get(
    '/announcements',
    authenticateWhen(requireAuth, () => true),
    validate({ query: S.listAnnouncements }),
    h(announcement.listAnnouncements)
  );
  router.get(
    '/announcements/:id',
    authenticateWhen(requireAuth, () => true),
    validate({ params: S.announcementIdParam }),
    h(announcement.getAnnouncement)
  );
  router.post(
    '/announcements',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createAnnouncement }),
    h(announcement.createAnnouncement)
  );
  router.patch(
    '/announcements/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.announcementIdParam, body: S.updateAnnouncement }),
    h(announcement.updateAnnouncement)
  );
  router.delete(
    '/announcements/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.announcementIdParam }),
    h(announcement.deleteAnnouncement)
  );
}

export { registerAnnouncementRoutes };
