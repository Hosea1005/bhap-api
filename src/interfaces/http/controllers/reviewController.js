'use strict';

const { ok, created } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createReviewController(useCases) {
  return {
    async runScoring(req, res) {
      const score = await useCases.runCreditScoring.execute({
        actor: req.user,
        applicationsId: req.params.id,
      });
      return created(res, score);
    },

    async getScore(req, res) {
      return ok(
        res,
        await useCases.getLatestScore.execute({ actor: req.user, applicationsId: req.params.id })
      );
    },

    async decide(req, res) {
      const application = await useCases.decideApplication.execute({
        actor: req.user,
        applicationsId: req.params.id,
        ...req.body,
      });
      return ok(res, application);
    },
  };
}

module.exports = { createReviewController };
