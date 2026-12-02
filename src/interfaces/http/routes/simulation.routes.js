'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
const { validate } = require('../middlewares/validate');
const { authorize } = require('../middlewares/auth');
const S = require('../validators');
const { ROLES } = require('../../../domain/constants');

const { NASABAH } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
 */
function registerSimulationRoutes(router, { controllers, middlewares }) {
  const { simulation } = controllers;
  const { requireAuth, simulationLimiter } = middlewares;

  router.post(
    '/simulations/installment',
    simulationLimiter,
    validate({ body: S.installment }),
    h(simulation.installment)
  );
  router.post(
    '/simulations/affordability',
    simulationLimiter,
    validate({ body: S.affordability }),
    h(simulation.affordability)
  );
  router.post(
    '/simulations',
    requireAuth,
    authorize(NASABAH),
    validate({ body: S.saveSimulation }),
    h(simulation.save)
  );
  router.get(
    '/simulations',
    requireAuth,
    authorize(NASABAH),
    validate({ query: S.listSimulations }),
    h(simulation.listMine)
  );
  router.delete(
    '/simulations/:id',
    requireAuth,
    authorize(NASABAH),
    validate({ params: S.idParam }),
    h(simulation.remove)
  );
}

module.exports = { registerSimulationRoutes };
