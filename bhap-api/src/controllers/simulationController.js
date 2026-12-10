import { ok, created, noContent, paginated, readPagination } from '../presenters/response.js';

/**
 * @param {{
 *   simulationService: import('../services/simulationService.js').default,
 *   simulationParameterService: import('../services/simulationParameterService.js').default
 * }} services
 */
function createSimulationController({ simulationService, simulationParameterService }) {
  return {
    async installment(req, res) {
      return ok(res, await simulationService.calculateInstallment(req.body));
    },

    async affordability(req, res) {
      return ok(res, await simulationService.calculateAffordability(req.body));
    },

    async save(req, res) {
      const saved = await simulationService.saveSimulation({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return created(res, saved);
    },

    async listMine(req, res) {
      const page = readPagination(req.query);
      const result = await simulationService.listMySimulations({
        appUsersId: req.user.appUsersId,
        simulationType: req.query.simulationType,
        page,
      });
      return paginated(res, result, page);
    },

    async remove(req, res) {
      await simulationService.deleteMySimulation({
        appUsersId: req.user.appUsersId,
        id: req.params.id,
      });
      return noContent(res);
    },

    async parameters(req, res) {
      return ok(res, await simulationParameterService.getSimulationParameters());
    },

    async updateParameters(req, res) {
      const { reason, ...changes } = req.body;
      return ok(
        res,
        await simulationParameterService.updateSimulationParameters({ actor: req.user, changes, reason })
      );
    },
  };
}

export { createSimulationController };
