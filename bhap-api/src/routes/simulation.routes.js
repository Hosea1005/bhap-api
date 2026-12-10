import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { NASABAH, ADMIN } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerSimulationRoutes(router, { controllers, middlewares }) {
  const { simulation } = controllers;
  const { requireAuth, simulationLimiter } = middlewares;

  // G4 publik: klien membaca batas DP/tenor/DSR/umur/ukuran file dari sini.
  router.get('/simulation-parameters', simulationLimiter, h(simulation.parameters));
  router.patch(
    '/simulation-parameters',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.updateSimulationParameters }),
    h(simulation.updateParameters)
  );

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
