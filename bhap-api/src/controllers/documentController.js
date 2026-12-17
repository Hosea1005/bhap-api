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
      // filename* untuk nama non-ASCII; filename polos sebagai cadangan.
      const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
      );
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

    async submitRevision(req, res) {
      return ok(
        res,
        await documentService.submitRevision({ actor: req.user, applicationsId: req.params.id })
      );
    },

    async extractUploadedDocument(req, res) {
      // OCR saat unggah: berkas tidak disimpan, hanya dibaca lalu dibuang.
      const result = await documentService.extractUploadedDocument({
        docType: req.body.docType,
        file: req.uploadedFile,
      });
      return ok(res, result);
    },

    async assistVerification(req, res) {
      // STAFF: saran lengkap; data KTP/NPWP yang terbaca disimpan ke profil pemohon.
      // NASABAH (pemilik): ringkasan pemeriksaan dokumennya sendiri, tanpa menulis apa pun.
      // Status verifikasi tidak pernah ditulis dari sini (itu verifyDocument / PATCH .../verify).
      const result = await documentService.assistDocumentVerification({
        actor: req.user,
        applicationsId: req.params.id,
        documentsId: req.params.docId,
      });
      return ok(res, result);
    },
  };
}

export { createDocumentController };
