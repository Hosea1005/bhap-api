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

export { registerSimulationRoutes };
