import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import { normalizeUploadedFile } from '../middlewares/upload.js';
import * as S from '../validators/index.js';
import { UPLOAD } from '../config/http.js';
import { ROLES } from '../constants.js';

const { STAFF, APPROVER, CREDIT_ADMIN, NASABAH } = ROLES;

/**
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerDocumentRoutes(router, { controllers, middlewares }) {
  const { document } = controllers;
  const { requireAuth, upload } = middlewares;

  // OCR saat unggah: nasabah memilih berkas di form, server membacanya dengan
  // AI dan mengembalikan hasil ekstraksi. Berkas TIDAK disimpan; unggahan
  // resmi tetap lewat POST /applications/:id/documents saat form dikirim.
  router.post(
    '/documents/extract',
    requireAuth,
    authorize(NASABAH),
    upload.single('file'),
    normalizeUploadedFile(UPLOAD.documentMimeTypes, { minImageSide: UPLOAD.minDocumentSide }),
    validate({ body: S.extractDocument }),
    h(document.extractUploadedDocument)
  );
  router.post(
    '/applications/:id/documents',
    requireAuth,
    authorize(NASABAH),
    upload.single('file'),
    normalizeUploadedFile(UPLOAD.documentMimeTypes, { minImageSide: UPLOAD.minDocumentSide }),
    validate({ params: S.idParam, body: S.uploadDocument }),
    h(document.uploadDocument)
  );
  // J2/J3: pemilik (NASABAH) dan petugas cabang (baca saja untuk APPROVER dan
  // CREDIT_ADMIN). ADMIN tidak membaca berkas KTP/slip gaji.
  router.get(
    '/applications/:id/documents',
    requireAuth,
    authorize(NASABAH, STAFF, APPROVER, CREDIT_ADMIN),
    validate({ params: S.idParam }),
    h(document.listDocuments)
  );
  // Satu-satunya jalan keluar berkas dokumen. Folder penyimpanan TIDAK boleh
  // dipasang dengan express.static: isinya KTP dan slip gaji.
  router.get(
    '/applications/:id/documents/:docId/file',
    requireAuth,
    authorize(NASABAH, STAFF, APPROVER, CREDIT_ADMIN),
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
  // J5: nasabah menyatakan perbaikan dokumen selesai.
  router.post(
    '/applications/:id/revision-submissions',
    requireAuth,
    authorize(NASABAH),
    validate({ params: S.idParam }),
    h(document.submitRevision)
  );
  // Asisten AI. STAFF: mengekstrak, membandingkan, dan menyimpan data KTP/NPWP
  // ke profil pemohon. NASABAH (pemilik): ringkasan pemeriksaan dokumennya
  // sendiri, tanpa menulis apa pun. Keputusan verifikasi
  // tetap lewat endpoint verify di atas.
  router.post(
    '/applications/:id/documents/:docId/assist',
    requireAuth,
    authorize(STAFF, NASABAH),
    validate({ params: S.documentParams }),
    h(document.assistVerification)
  );
}

export { registerDocumentRoutes };
