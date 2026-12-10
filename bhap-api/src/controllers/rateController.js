import { ok, created, list } from '../presenters/response.js';

/**
 * @param {{
 *   rateService: import('../services/rateService.js').default
 * }} services
 */
function createRateController({ rateService }) {
  return {
    async listRates(req, res) {
      const items = await rateService.listRates({
        includeInactive: req.query.includeInactive,
        actor: req.user,
      });
      return list(res, items);
    },

    async getRate(req, res) {
      return ok(res, await rateService.getRate({ id: req.params.id }));
    },

    async createRate(req, res) {
      return created(res, await rateService.createRate({ ...req.body, actor: req.user }));
    },

    async updateRate(req, res) {
      return ok(res, await rateService.updateRate({ id: req.params.id, ...req.body, actor: req.user }));
    },
  };
}

export { createRateController };
