import { ok, created, paginated, readPagination } from '../presenters/response.js';

/**
 * @param {{
 *   developerService: import('../services/developerService.js').default
 * }} services
 */
function createDeveloperController({ developerService }) {
  return {
    async listDevelopers(req, res) {
      const page = readPagination(req.query);
      const result = await developerService.listDevelopers({ page });
      return paginated(res, result, page);
    },

    async getDeveloper(req, res) {
      return ok(res, await developerService.getDeveloper({ id: req.params.id }));
    },

    async createDeveloper(req, res) {
      return created(res, await developerService.createDeveloper(req.body));
    },

    async updateDeveloper(req, res) {
      return ok(res, await developerService.updateDeveloper({ id: req.params.id, ...req.body }));
    },
  };
}

export { createDeveloperController };
