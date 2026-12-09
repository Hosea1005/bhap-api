import path from 'node:path';

import { ok, created } from '../presenters/response.js';
import { presentImage } from '../presenters/propertyImage.js';

/**
 * @param {{
 *   propertyImageService: import('../services/propertyImageService.js').default
 * }} services
 */
function createPropertyImageController({ propertyImageService }) {
  return {
    async listImages(req, res) {
      const images = await propertyImageService.listPropertyImages({ propertiesId: req.params.id });
      return ok(res, images.map((image) => presentImage(req.baseUrl, image)));
    },

    async imageFile(req, res) {
      const { stream, storageKey } = await propertyImageService.getPropertyImageFile({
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
      const image = await propertyImageService.addPropertyImage({
        propertiesId: req.params.id,
        file: req.uploadedFile,
        isPrimary: req.body.isPrimary ?? false,
        sortOrder: req.body.sortOrder ?? 0,
      });
      return created(res, presentImage(req.baseUrl, image));
    },

    async setPrimaryImage(req, res) {
      const image = await propertyImageService.setPrimaryImage({
        propertiesId: req.params.id,
        imageId: req.params.imageId,
      });
      return ok(res, presentImage(req.baseUrl, image));
    },

    async removeImage(req, res) {
      await propertyImageService.removePropertyImage({
        propertiesId: req.params.id,
        imageId: req.params.imageId,
      });
      return ok(res, { message: 'Foto properti berhasil dihapus.' });
    },
  };
}

export { createPropertyImageController };
