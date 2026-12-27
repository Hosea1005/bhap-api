import { ok, list } from '../presenters/response.js';

/**
 * @param {{
 *   dashboardService: import('../services/dashboardService.js').default,
 *   healthService: import('../services/healthService.js').default
 * }} services
 */
function createDashboardController({ dashboardService, healthService }) {
  return {
    async summary(req, res) {
      return ok(res, await dashboardService.getDashboardSummary({ ...req.query, actor: req.user }));
    },

    async byCity(req, res) {
      return list(res, await dashboardService.getDashboardByCity({ actor: req.user }));
    },

    async byBranch(req, res) {
      return list(res, await dashboardService.getDashboardByBranch({ actor: req.user }));
    },

    async attention(req, res) {
      return list(res, await dashboardService.getDashboardAttention());
    },

    async pipeline(req, res) {
      return ok(res, await dashboardService.getDashboardPipeline({ actor: req.user }));
    },

    /**
     * Q1. Database turun -> healthService melempar ServiceUnavailableError
     * (503); pemantau membaca status code, bukan isi body.
     */
    async health(req, res) {
      return ok(res, await healthService.checkHealth());
    },
  };
}

export { createDashboardController };
