import { ok } from '../presenters/response.js';

/**
 * @param {{
 *   dashboardService: import('../services/dashboardService.js').default,
 *   healthService: import('../services/healthService.js').default
 * }} services
 */
function createDashboardController({ dashboardService, healthService }) {
  return {
    async summary(req, res) {
      return ok(res, await dashboardService.getDashboardSummary(req.query));
    },

    async byCity(req, res) {
      return ok(res, await dashboardService.getDashboardByCity());
    },

    async pipeline(req, res) {
      return ok(res, await dashboardService.getDashboardPipeline());
    },

    async health(req, res) {
      const result = await healthService.checkHealth();
      // 503 ketika database tidak terjangkau: pemantau membaca status code,
      // bukan isi body.
      return res.status(result.database === 'up' ? 200 : 503).json({ data: result });
    },
  };
}

export { createDashboardController };
