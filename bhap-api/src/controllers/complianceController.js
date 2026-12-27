import { ok } from '../presenters/response.js';

/**
 * @param {{
 *   complianceService: import('../services/complianceService.js').default
 * }} services
 */
function createComplianceController({ complianceService }) {
  return {
    async verifyIdentity(req, res) {
      const result = await complianceService.verifyIdentity({
        actor: req.user,
        applicationsId: req.params.id,
        nik: req.body.nik,
      });
      return ok(res, result);
    },

    async checkCreditBureau(req, res) {
      const result = await complianceService.checkCreditBureau({
        actor: req.user,
        applicationsId: req.params.id,
        nik: req.body.nik,
      });
      return ok(res, result);
    },
  };
}

export { createComplianceController };
