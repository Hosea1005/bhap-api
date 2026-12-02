'use strict';

const { ok, created, paginated, readPagination } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createRateController(useCases) {
  return {
    async listRates(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.listRates.execute({
        includeInactive: req.query.includeInactive,
        page,
      });
      return paginated(res, result, page);
    },

    async getRate(req, res) {
      return ok(res, await useCases.getRate.execute({ id: req.params.id }));
    },

    async createRate(req, res) {
      return created(res, await useCases.createRate.execute(req.body));
    },

    async updateRate(req, res) {
      return ok(res, await useCases.updateRate.execute({ id: req.params.id, ...req.body }));
    },
  };
}

module.exports = { createRateController };
