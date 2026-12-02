'use strict';

const { ok, created, paginated, readPagination } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createDeveloperController(useCases) {
  return {
    async listDevelopers(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.listDevelopers.execute({ page });
      return paginated(res, result, page);
    },

    async getDeveloper(req, res) {
      return ok(res, await useCases.getDeveloper.execute({ id: req.params.id }));
    },

    async createDeveloper(req, res) {
      return created(res, await useCases.createDeveloper.execute(req.body));
    },

    async updateDeveloper(req, res) {
      return ok(res, await useCases.updateDeveloper.execute({ id: req.params.id, ...req.body }));
    },
  };
}

module.exports = { createDeveloperController };
