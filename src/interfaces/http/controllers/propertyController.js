'use strict';

const { ok, created, paginated, readPagination } = require('../presenters/response');
const { presentImage, presentListItem } = require('../presenters/propertyImage');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createPropertyController(useCases) {
  return {
    async searchProperties(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.searchProperties.execute({ ...req.query, page });
      const items = result.items.map((item) => presentListItem(req.baseUrl, item));
      return paginated(res, { ...result, items }, page);
    },

    async getProperty(req, res) {
      const detail = await useCases.getPropertyDetail.execute({ id: req.params.id });
      const images = detail.images.map((image) => presentImage(req.baseUrl, image));
      return ok(res, { ...detail, images });
    },

    async createProperty(req, res) {
      return created(res, await useCases.createProperty.execute(req.body));
    },

    async updateProperty(req, res) {
      return ok(res, await useCases.updateProperty.execute({ id: req.params.id, ...req.body }));
    },

    async setPropertyStatus(req, res) {
      return ok(
        res,
        await useCases.setPropertyStatus.execute({ id: req.params.id, status: req.body.status })
      );
    },

    async deleteProperty(req, res) {
      return ok(res, await useCases.deleteProperty.execute({ id: req.params.id }));
    },
  };
}

module.exports = { createPropertyController };
