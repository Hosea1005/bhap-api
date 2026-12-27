import { ok, created } from '../presenters/response.js';

/**
 * @param {{
 *   scoringService: import('../services/scoringService.js').default,
 *   decisionService: import('../services/decisionService.js').default
 * }} services
 */
function createReviewController({ scoringService, decisionService }) {
  return {
    async runScoring(req, res) {
      const score = await scoringService.runCreditScoring({
        actor: req.user,
        applicationsId: req.params.id,
      });
      return created(res, score);
    },

    async getScore(req, res) {
      return ok(
        res,
        await scoringService.getLatestScore({ actor: req.user, applicationsId: req.params.id })
      );
    },

    async explainScore(req, res) {
      return ok(
        res,
        await scoringService.explainCreditScore({ actor: req.user, applicationsId: req.params.id })
      );
    },

    async predict(req, res) {
      return ok(
        res,
        await scoringService.predictApplication({
          actor: req.user,
          applicationsId: req.params.id,
          narrative: req.query.narrative === true,
        })
      );
    },

    async decide(req, res) {
      const application = await decisionService.decideApplication({
        actor: req.user,
        applicationsId: req.params.id,
        ...req.body,
      });
      return ok(res, application);
    },

    async approve(req, res) {
      return ok(
        res,
        await decisionService.decideAsApprover({
          actor: req.user,
          applicationsId: req.params.id,
          action: req.body.action,
          notes: req.body.notes,
        })
      );
    },

    async draftDecisionNotes(req, res) {
      return ok(
        res,
        await scoringService.draftDecisionNotes({
          actor: req.user,
          applicationsId: req.params.id,
          action: req.body.action,
        })
      );
    },
  };
}

export { createReviewController };
