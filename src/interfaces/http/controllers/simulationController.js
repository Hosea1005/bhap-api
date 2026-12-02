'use strict';

const {
  ok,
  created,
  noContent,
  paginated,
  readPagination,
} = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createSimulationController(useCases) {
  return {
    async installment(req, res) {
      return ok(res, await useCases.calculateInstallment.execute(req.body));
    },

    async affordability(req, res) {
      return ok(res, await useCases.calculateAffordability.execute(req.body));
    },

    async save(req, res) {
      const saved = await useCases.saveSimulation.execute({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return created(res, saved);
    },

    async listMine(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.listMySimulations.execute({
        appUsersId: req.user.appUsersId,
        simulationType: req.query.simulationType,
        page,
      });
      return paginated(res, result, page);
    },

    async remove(req, res) {
      await useCases.deleteMySimulation.execute({
        appUsersId: req.user.appUsersId,
        id: req.params.id,
      });
      return noContent(res);
    },
  };
}

module.exports = { createSimulationController };
