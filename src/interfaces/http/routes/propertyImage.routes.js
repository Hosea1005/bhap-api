'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
const { validate } = require('../middlewares/validate');
const { authorize } = require('../middlewares/auth');
const { normalizeUploadedFile } = require('../middlewares/upload');
const S = require('../validators');
const { UPLOAD } = require('../constants');
const { ROLES } = require('../../../domain/constants');

const { ADMIN } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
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
    normalizeUploadedFile(UPLOAD.imageMimeTypes),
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

module.exports = { registerPropertyImageRoutes };
