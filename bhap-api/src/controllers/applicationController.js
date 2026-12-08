import { ok, created, paginated, readPagination } from '../presenters/response.js';

/**
 * @param {{
 *   applicationService: import('../services/applicationService.js').default
 * }} services
 */
function createApplicationController({ applicationService }) {
  return {
    async create(req, res) {
      const application = await applicationService.createApplication({
        appUsersId: req.user.appUsersId,
        ...req.body,
      });
      return created(res, application);
    },

    async search(req, res) {
      const page = readPagination(req.query);
      // actor diteruskan utuh; service yang memutuskan penyaringan per peran.
      // Controller tidak boleh memutuskan itu sendiri -- aturan kepemilikan
      // adalah aturan bisnis, bukan urusan HTTP.
      const result = await applicationService.searchApplications({
        actor: req.user,
        filter: req.query,
        page,
      });
      return paginated(res, result, page);
    },

    async detail(req, res) {
      return ok(
        res,
        await applicationService.getApplicationDetail({ actor: req.user, id: req.params.id })
      );
    },

    async timeline(req, res) {
      return ok(
        res,
        await applicationService.getApplicationTimeline({ actor: req.user, id: req.params.id })
      );
    },
  };
}

export { createApplicationController };
