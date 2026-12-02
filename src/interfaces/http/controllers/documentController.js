'use strict';

const { ok, created } = require('../presenters/response');

/**
 * @param {ReturnType<typeof import('../../../main/container').buildContainer>['useCases']} useCases
 */
function createDocumentController(useCases) {
  return {
    async uploadDocument(req, res) {
      const document = await useCases.uploadDocument.execute({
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
        await useCases.listDocuments.execute({ actor: req.user, applicationsId: req.params.id })
      );
    },

    async downloadDocument(req, res) {
      const { stream, mimeType, fileName } = await useCases.downloadDocument.execute({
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
      const document = await useCases.verifyDocument.execute({
        actor: req.user,
        applicationsId: req.params.id,
        documentsId: req.params.docId,
        ...req.body,
      });
      return ok(res, document);
    },
  };
}

module.exports = { createDocumentController };
