'use strict';

const { ok, created, noContent, paginated, readPagination } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../container').buildContainer>['useCases']} useCases
 */
function createCatalogController(useCases) {
  return {
    // ----------------------------------------------------------- developers
    async listDevelopers(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.listDevelopers.execute({ page });
      return paginated(res, result, page);
    },

    async getDeveloper(req, res) {
      return ok(res, await useCases.getDeveloper.execute({ id: req.params.id }));
    },

    async createDeveloper(req, res) {
      return created(res, await useCases.createDeveloper.execute(req.body));
    },

    async updateDeveloper(req, res) {
      return ok(res, await useCases.updateDeveloper.execute({ id: req.params.id, ...req.body }));
    },

    // ---------------------------------------------------------------- rates
    async listRates(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.listRates.execute({
        includeInactive: req.query.includeInactive,
        page,
      });
      return paginated(res, result, page);
    },

    async getRate(req, res) {
      return ok(res, await useCases.getRate.execute({ id: req.params.id }));
    },

    async createRate(req, res) {
      return created(res, await useCases.createRate.execute(req.body));
    },

    async updateRate(req, res) {
      return ok(res, await useCases.updateRate.execute({ id: req.params.id, ...req.body }));
    },

    // ----------------------------------------------------------- properties
    async searchProperties(req, res) {
      const page = readPagination(req.query);
      const result = await useCases.searchProperties.execute({ ...req.query, page });
      return paginated(res, result, page);
    },

    async getProperty(req, res) {
      return ok(res, await useCases.getPropertyDetail.execute({ id: req.params.id }));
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

    // ------------------------------------------------------ property images
    async listImages(req, res) {
      return ok(res, await useCases.listPropertyImages.execute({ propertiesId: req.params.id }));
    },

    async addImage(req, res) {
      const image = await useCases.addPropertyImage.execute({
        propertiesId: req.params.id,
        file: req.uploadedFile,
        isPrimary: req.body.isPrimary ?? false,
        sortOrder: req.body.sortOrder ?? 0,
      });
      return created(res, image);
    },

    async setPrimaryImage(req, res) {
      const image = await useCases.setPrimaryImage.execute({
        propertiesId: req.params.id,
        imageId: req.params.imageId,
      });
      return ok(res, image);
    },

    async removeImage(req, res) {
      await useCases.removePropertyImage.execute({
        propertiesId: req.params.id,
        imageId: req.params.imageId,
      });
      return noContent(res);
    },
  };
}

module.exports = { createCatalogController };
