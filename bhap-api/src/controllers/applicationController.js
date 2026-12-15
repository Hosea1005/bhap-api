import { ok, created, paginated, readPagination } from '../presenters/response.js';

/**
 * @param {{
 *   applicationService: import('../services/applicationService.js').default
 * }} services
 */
function createApplicationController({ applicationService }) {
  return {
    async create(req, res) {
      return created(res, await applicationService.createApplication({ actor: req.user, input: req.body }));
    },

    async search(req, res) {
      const page = readPagination(req.query);
      // actor diteruskan utuh; service yang memutuskan penyaringan per peran.
      const { status, ...rest } = req.query;
      const result = await applicationService.searchApplications({
        actor: req.user,
        filter: { ...rest, statuses: status },
        page,
      });
      return paginated(res, result, page);
    },

    async detail(req, res) {
      return ok(res, await applicationService.getApplicationDetail({ actor: req.user, id: req.params.id }));
    },

    async timeline(req, res) {
      return ok(res, await applicationService.getApplicationTimeline({ actor: req.user, id: req.params.id }));
    },

    async requestConfirmation(req, res) {
      return created(
        res,
        await applicationService.requestConfirmation({ actor: req.user, id: req.params.id, ...req.body })
      );
    },

    async requestPreConfirmation(req, res) {
      return created(res, await applicationService.requestPreConfirmation({ actor: req.user, ...req.body }));
    },

    async preConfirmation(req, res) {
      return ok(
        res,
        await applicationService.getPreConfirmation({ actor: req.user, confirmationId: req.params.confirmationId })
      );
    },

    async confirmation(req, res) {
      return ok(
        res,
        await applicationService.getConfirmation({
          actor: req.user,
          id: req.params.id,
          confirmationId: req.params.confirmationId,
        })
      );
    },
  };
}

export { createApplicationController };
