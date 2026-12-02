'use strict';

const path = require('node:path');

const { ok, created, noContent } = require('../presenters/response');
const { presentImage } = require('../presenters/propertyImage');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createPropertyImageController(useCases) {
  return {
    async listImages(req, res) {
      const images = await useCases.listPropertyImages.execute({ propertiesId: req.params.id });
      return ok(res, images.map((image) => presentImage(req.baseUrl, image)));
    },

    async imageFile(req, res) {
      const { stream, storageKey } = await useCases.getPropertyImageFile.execute({
        propertiesId: req.params.id,
        imageId: req.params.imageId,
      });

      res.type(path.extname(storageKey));
      // helmet memasang same-origin, yang membuat <img> di web beda origin
      // gagal memuat. Foto listing memang publik.
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=3600');

      stream.on('error', (error) => res.destroy(error));
      return stream.pipe(res);
    },

    async addImage(req, res) {
      const image = await useCases.addPropertyImage.execute({
        propertiesId: req.params.id,
        file: req.uploadedFile,
        isPrimary: req.body.isPrimary ?? false,
        sortOrder: req.body.sortOrder ?? 0,
      });
      return created(res, presentImage(req.baseUrl, image));
    },

    async setPrimaryImage(req, res) {
      const image = await useCases.setPrimaryImage.execute({
        propertiesId: req.params.id,
        imageId: req.params.imageId,
      });
      return ok(res, presentImage(req.baseUrl, image));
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

module.exports = { createPropertyImageController };
