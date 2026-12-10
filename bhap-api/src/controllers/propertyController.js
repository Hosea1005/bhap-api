import { ok, created, list, paginated, readPagination } from '../presenters/response.js';
import { presentListItem, presentDetail } from '../presenters/propertyImage.js';

/**
 * @param {{
 *   propertyService: import('../services/propertyService.js').default
 * }} services
 */
function createPropertyController({ propertyService }) {
  return {
    async searchProperties(req, res) {
      const page = readPagination(req.query);
      const result = await propertyService.searchProperties({
        ...req.query,
        page,
        actor: req.user,
      });
      const items = result.items.map((item) => presentListItem(req.baseUrl, item));
      return paginated(res, { ...result, items }, page);
    },

    async listLocations(req, res) {
      return list(res, await propertyService.listLocations());
    },

    async getProperty(req, res) {
      const detail = await propertyService.getPropertyDetail({ id: req.params.id, actor: req.user });
      return ok(res, presentDetail(req.baseUrl, detail));
    },

    async createProperty(req, res) {
      const detail = await propertyService.createProperty({ ...req.body, actor: req.user });
      return created(res, presentDetail(req.baseUrl, detail));
    },

    async updateProperty(req, res) {
      const detail = await propertyService.updateProperty({
        id: req.params.id,
        ...req.body,
        actor: req.user,
      });
      return ok(res, presentDetail(req.baseUrl, detail));
    },

    async setPropertyStatus(req, res) {
      const detail = await propertyService.setPropertyStatus({
        id: req.params.id,
        status: req.body.status,
        actor: req.user,
      });
      return ok(res, presentDetail(req.baseUrl, detail));
    },

    async deleteProperty(req, res) {
      return ok(res, await propertyService.deleteProperty({ id: req.params.id, actor: req.user }));
    },
  };
}

export { createPropertyController };
