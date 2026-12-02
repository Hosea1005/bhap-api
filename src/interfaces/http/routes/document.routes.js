'use strict';

const { asyncHandler: h } = require('../middlewares/asyncHandler');
const { validate } = require('../middlewares/validate');
const { authorize } = require('../middlewares/auth');
const { normalizeUploadedFile } = require('../middlewares/upload');
const S = require('../validators');
const { UPLOAD } = require('../constants');
const { ROLES } = require('../../../domain/constants');

const { STAFF, NASABAH } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types').RouteDeps} deps
 */
function registerDocumentRoutes(router, { controllers, middlewares }) {
  const { document } = controllers;
  const { requireAuth, upload } = middlewares;

  router.post(
    '/applications/:id/documents',
    requireAuth,
    authorize(NASABAH),
    upload.single('file'),
    normalizeUploadedFile(UPLOAD.documentMimeTypes),
    validate({ params: S.idParam, body: S.uploadDocument }),
    h(document.uploadDocument)
  );
  router.get(
    '/applications/:id/documents',
    requireAuth,
    validate({ params: S.idParam }),
    h(document.listDocuments)
  );
  // Satu-satunya jalan keluar berkas dokumen. Folder penyimpanan TIDAK boleh
  // dipasang dengan express.static: isinya KTP dan slip gaji.
  router.get(
    '/applications/:id/documents/:docId/file',
    requireAuth,
    validate({ params: S.documentParams }),
    h(document.downloadDocument)
  );
  router.patch(
    '/applications/:id/documents/:docId/verify',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.documentParams, body: S.verifyDocument }),
    h(document.verifyDocument)
  );
}

module.exports = { registerDocumentRoutes };
