import { Router } from 'express';

import { registerHealthRoutes } from './health.routes.js';
import { registerDeveloperRoutes } from './developer.routes.js';
import { registerRateRoutes } from './rate.routes.js';
import { registerPropertyRoutes } from './property.routes.js';
import { registerPropertyImageRoutes } from './propertyImage.routes.js';
import { registerSimulationRoutes } from './simulation.routes.js';
import { registerApplicationRoutes } from './application.routes.js';
import { registerDocumentRoutes } from './document.routes.js';
import { registerReviewRoutes } from './review.routes.js';
import { registerAkadRoutes } from './akad.routes.js';
import { registerDashboardRoutes } from './dashboard.routes.js';
import { registerComplianceRoutes } from './compliance.routes.js';
import { registerBranchRoutes } from './branch.routes.js';
import { registerNotificationRoutes } from './notification.routes.js';
import { registerDeviceRoutes } from './device.routes.js';
import { registerFirebaseRoutes } from './firebase.routes.js';
import { registerAuditLogRoutes } from './auditLog.routes.js';
import { registerAnnouncementRoutes } from './announcement.routes.js';

/**
 * Titik rakit seluruh route. Satu berkas per fitur (*.routes.js), dan daftar
 * fiturnya terlihat lengkap di sini.
 *
 * /users/** tidak ada di sini: akun (profil, password, peran, status aktif)
 * dikelola service auth (Java), dan API Gateway mengarahkan path itu ke sana.
 *
 * Urutan middleware selalu sama: authenticate -> authorize -> validate ->
 * controller. authenticate lebih dulu karena authorize membaca req.user;
 * validate terakhir supaya permintaan tanpa izin ditolak sebelum body-nya
 * sempat diurai.
 */
function createRoutes({ controllers, middlewares }) {
  const router = Router();
  const deps = { controllers, middlewares };

  registerHealthRoutes(router, deps);
  registerDeveloperRoutes(router, deps);
  registerRateRoutes(router, deps);
  registerPropertyRoutes(router, deps);
  registerPropertyImageRoutes(router, deps);
  registerSimulationRoutes(router, deps);
  registerApplicationRoutes(router, deps);
  registerDocumentRoutes(router, deps);
  registerReviewRoutes(router, deps);
  registerAkadRoutes(router, deps);
  registerDashboardRoutes(router, deps);
  registerComplianceRoutes(router, deps);
  registerBranchRoutes(router, deps);
  registerNotificationRoutes(router, deps);
  registerDeviceRoutes(router, deps);
  registerFirebaseRoutes(router, deps);
  registerAuditLogRoutes(router, deps);
  registerAnnouncementRoutes(router, deps);

  return router;
}

export { createRoutes };
