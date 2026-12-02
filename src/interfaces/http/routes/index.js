'use strict';

const { Router } = require('express');

const { createRateLimiters } = require('../middlewares/rateLimiters');
const { registerHealthRoutes } = require('./health.routes');
const { registerAuthRoutes } = require('./auth.routes');
const { registerUserRoutes } = require('./user.routes');
const { registerDeveloperRoutes } = require('./developer.routes');
const { registerRateRoutes } = require('./rate.routes');
const { registerPropertyRoutes } = require('./property.routes');
const { registerPropertyImageRoutes } = require('./propertyImage.routes');
const { registerSimulationRoutes } = require('./simulation.routes');
const { registerApplicationRoutes } = require('./application.routes');
const { registerDocumentRoutes } = require('./document.routes');
const { registerReviewRoutes } = require('./review.routes');
const { registerDashboardRoutes } = require('./dashboard.routes');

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

  return router;
}

module.exports = { createRoutes };
