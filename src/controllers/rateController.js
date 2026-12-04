import { ok, created, paginated, readPagination } from '../presenters/response.js';

/**
 * @param {{
 *   rateService: import('../services/rateService.js').default
 * }} services
 */
function createRateController({ rateService }) {
  return {
    async listRates(req, res) {
      const page = readPagination(req.query);
      const result = await rateService.listRates({
        includeInactive: req.query.includeInactive,
        actor: req.user,
        page,
      });
      return paginated(res, result, page);
    },

    async getRate(req, res) {
      return ok(res, await rateService.getRate({ id: req.params.id }));
    },

    async createRate(req, res) {
      return created(res, await rateService.createRate(req.body));
    },

    async updateRate(req, res) {
      return ok(res, await rateService.updateRate({ id: req.params.id, ...req.body }));
    },
  };
}

export { createRateController };
