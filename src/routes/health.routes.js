import { asyncHandler as h } from '../middlewares/asyncHandler.js';
/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerHealthRoutes(router, { controllers }) {
  const { dashboard } = controllers;

  router.get('/health', h(dashboard.health));
}

export { registerHealthRoutes };
