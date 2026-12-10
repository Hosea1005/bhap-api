import { ok, created, list, paginated, readPagination } from '../presenters/response.js';

/**
 * @param {{
 *   developerService: import('../services/developerService.js').default
 * }} services
 */
function createDeveloperController({ developerService }) {
  return {
    async listDevelopers(req, res) {
      const page = readPagination(req.query);
      const result = await developerService.listDevelopers({ page, actor: req.user });
      // Varian publik: daftar pendek tanpa meta.
      if (result.public) return list(res, result.items);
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
