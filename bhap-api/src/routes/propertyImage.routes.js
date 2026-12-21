import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import { normalizeUploadedFile } from '../middlewares/upload.js';
import * as S from '../validators/index.js';
import { UPLOAD } from '../config/http.js';
import { ROLES } from '../constants.js';

const { ADMIN } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerPropertyImageRoutes(router, { controllers, middlewares }) {
  const { propertyImage } = controllers;
  const { requireAuth, upload } = middlewares;

  router.get(
    '/properties/:id/images',
    validate({ params: S.idParam }),
    h(propertyImage.listImages)
  );
  router.get(
    '/properties/:id/images/:imageId/file',
    validate({ params: S.propertyImageParams }),
    h(propertyImage.imageFile)
  );
  router.post(
    '/properties/:id/images',
    requireAuth,
    authorize(ADMIN),
    upload.single('file'),
    normalizeUploadedFile(UPLOAD.imageMimeTypes, { minImageSide: UPLOAD.minPhotoSide }),
    validate({ params: S.idParam, body: S.addPropertyImage }),
    h(propertyImage.addImage)
  );
  router.patch(
    '/properties/:id/images/:imageId/primary',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.propertyImageParams }),
    h(propertyImage.setPrimaryImage)
  );
  router.delete(
    '/properties/:id/images/:imageId',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.propertyImageParams }),
    h(propertyImage.removeImage)
  );
}

export { registerPropertyImageRoutes };
