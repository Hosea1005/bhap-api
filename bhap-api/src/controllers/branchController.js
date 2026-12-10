import { ok, created, list } from '../presenters/response.js';

/**
 * @param {{
 *   branchService: import('../services/branchService.js').default
 * }} services
 */
function createBranchController({ branchService }) {
  return {
    async listBranches(req, res) {
      // Daftar pendek: tanpa meta paginasi.
      return list(res, await branchService.listBranches({ ...req.query, actor: req.user }));
    },

    async createBranch(req, res) {
      return created(res, await branchService.createBranch(req.body));
    },

    async updateBranch(req, res) {
      return ok(res, await branchService.updateBranch({ id: req.params.id, ...req.body }));
    },
  };
}

export { createBranchController };
