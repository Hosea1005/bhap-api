'use strict';

const { ok, created, paginated, readPagination } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createApplicationController(useCases) {
  return {
    async create(req, res) {
      const application = await useCases.createApplication.execute({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return created(res, application);
    },

    async search(req, res) {
      const page = readPagination(req.query);
      // actor diteruskan utuh; use case yang memutuskan penyaringan per peran.
      // Controller tidak boleh memutuskan itu sendiri -- aturan kepemilikan
      // adalah aturan bisnis, bukan urusan HTTP.
      const result = await useCases.searchApplications.execute({
        actor: req.user,
        filter: req.query,
        page,
      });
      return paginated(res, result, page);
    },

    async detail(req, res) {
      return ok(
        res,
        await useCases.getApplicationDetail.execute({ actor: req.user, id: req.params.id })
      );
    },

    async timeline(req, res) {
      return ok(
        res,
        await useCases.getApplicationTimeline.execute({ actor: req.user, id: req.params.id })
      );
    },
  };
}

module.exports = { createApplicationController };
