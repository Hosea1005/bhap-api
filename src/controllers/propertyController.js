import { ok, created, paginated, readPagination } from '../presenters/response.js';
import { presentImage, presentListItem } from '../presenters/propertyImage.js';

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

    async getProperty(req, res) {
      const detail = await propertyService.getPropertyDetail({ id: req.params.id });
      const images = detail.images.map((image) => presentImage(req.baseUrl, image));
      return ok(res, { ...detail, images });
    },

    async createProperty(req, res) {
      return created(res, await propertyService.createProperty(req.body));
    },

    async updateProperty(req, res) {
      return ok(res, await propertyService.updateProperty({ id: req.params.id, ...req.body }));
    },

    async setPropertyStatus(req, res) {
      return ok(
        res,
        await propertyService.setPropertyStatus({ id: req.params.id, status: req.body.status })
      );
    },

    async deleteProperty(req, res) {
      return ok(res, await propertyService.deleteProperty({ id: req.params.id }));
    },
  };
}

export { createPropertyController };
