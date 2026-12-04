import { Router } from 'express';

import { createRateLimiters } from '../middlewares/rateLimiters.js';
import { registerHealthRoutes } from './health.routes.js';
import { registerAuthRoutes } from './auth.routes.js';
import { registerUserRoutes } from './user.routes.js';
import { registerDeveloperRoutes } from './developer.routes.js';
import { registerRateRoutes } from './rate.routes.js';
import { registerPropertyRoutes } from './property.routes.js';
import { registerPropertyImageRoutes } from './propertyImage.routes.js';
import { registerSimulationRoutes } from './simulation.routes.js';
import { registerApplicationRoutes } from './application.routes.js';
import { registerDocumentRoutes } from './document.routes.js';
import { registerReviewRoutes } from './review.routes.js';
import { registerDashboardRoutes } from './dashboard.routes.js';
import { registerComplianceRoutes } from './compliance.routes.js';

/**
 * Titik rakit seluruh route. Satu berkas per fitur (*.routes.js), dan daftar
 * fiturnya terlihat lengkap di sini.
 *
 * Urutan middleware selalu sama: authenticate -> authorize -> validate ->
 * controller. authenticate lebih dulu karena authorize membaca req.user;
 * validate terakhir supaya permintaan tanpa izin ditolak sebelum body-nya
 * sempat diurai.
 */
function createRoutes({ controllers, middlewares }) {
  const router = Router();
  const deps = { controllers, middlewares: { ...middlewares, ...createRateLimiters() } };

  registerHealthRoutes(router, deps);
  registerAuthRoutes(router, deps);
  registerUserRoutes(router, deps);
  registerDeveloperRoutes(router, deps);
  registerRateRoutes(router, deps);
  registerPropertyRoutes(router, deps);
  registerPropertyImageRoutes(router, deps);
  registerSimulationRoutes(router, deps);
  registerApplicationRoutes(router, deps);
  registerDocumentRoutes(router, deps);
  registerReviewRoutes(router, deps);
  registerDashboardRoutes(router, deps);
  registerComplianceRoutes(router, deps);

  return router;
}

export { createRoutes };
