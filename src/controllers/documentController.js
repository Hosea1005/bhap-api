import { ok, created } from '../presenters/response.js';

/**
 * @param {{
 *   documentService: import('../services/documentService.js').default
 * }} services
 */
function createDocumentController({ documentService }) {
  return {
    async uploadDocument(req, res) {
      const document = await documentService.uploadDocument({
        actor: req.user,
        applicationsId: req.params.id,
        docType: req.body.docType,
        file: req.uploadedFile,
      });
      return created(res, document);
    },

    async listDocuments(req, res) {
      return ok(
        res,
        await documentService.listDocuments({ actor: req.user, applicationsId: req.params.id })
      );
    },

    async downloadDocument(req, res) {
      const { stream, mimeType, fileName } = await documentService.downloadDocument({
        actor: req.user,
        applicationsId: req.params.id,
        documentsId: req.params.docId,
      });

      res.setHeader('Content-Type', mimeType);
      // inline, bukan attachment: klien menampilkannya sebagai pratinjau.
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
      // Berkas berisi data identitas. Tanpa header ini, proxy atau CDN di
      // tengah jalan boleh menyimpan salinannya.
      res.setHeader('Cache-Control', 'private, no-store');

      stream.on('error', (error) => res.destroy(error));
      return stream.pipe(res);
    },

    async verifyDocument(req, res) {
      const document = await documentService.verifyDocument({
        actor: req.user,
        applicationsId: req.params.id,
        documentsId: req.params.docId,
        ...req.body,
      });
      return ok(res, document);
    },

    async assistVerification(req, res) {
      // Hanya saran untuk staf -- tidak pernah menulis status verifikasi.
      // Staf tetap memakai verifyDocument (PATCH .../verify) di atas untuk itu.
      const result = await documentService.assistDocumentVerification({
        applicationsId: req.params.id,
        documentsId: req.params.docId,
      });
      return ok(res, result);
    },
  };
}

export { createDocumentController };
