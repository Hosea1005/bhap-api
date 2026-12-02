'use strict';

const { ok } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createDashboardController(useCases) {
  return {
    async summary(req, res) {
      return ok(res, await useCases.getDashboardSummary.execute(req.query));
    },

    async byCity(req, res) {
      return ok(res, await useCases.getDashboardByCity.execute());
    },

    async pipeline(req, res) {
      return ok(res, await useCases.getDashboardPipeline.execute());
    },

    async health(req, res) {
      const result = await useCases.checkHealth.execute();
      // 503 ketika database tidak terjangkau: pemantau membaca status code,
      // bukan isi body.
      return res.status(result.database === 'up' ? 200 : 503).json({ data: result });
    },
  };
}

module.exports = { createDashboardController };
