import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import { normalizeUploadedFile } from '../middlewares/upload.js';
import * as S from '../validators/index.js';
import { UPLOAD } from '../config/http.js';
import { ROLES } from '../constants.js';

const { STAFF, NASABAH } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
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
  // Asisten AI: mengekstrak, membandingkan, dan menyimpan data KTP/NPWP ke
  // profil pemohon. Keputusan verifikasi tetap lewat endpoint verify di atas.
  router.post(
    '/applications/:id/documents/:docId/assist',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.documentParams }),
    h(document.assistVerification)
  );
}

export { registerDocumentRoutes };
