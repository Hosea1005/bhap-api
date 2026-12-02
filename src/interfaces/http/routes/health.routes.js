'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
 */
function registerHealthRoutes(router, { controllers }) {
  const { dashboard } = controllers;

  router.get('/health', h(dashboard.health));
}

module.exports = { registerHealthRoutes };
