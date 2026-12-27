import { ok, created } from '../presenters/response.js';
import { AKAD_ACTION } from '../constants.js';

/**
 * R1-R4. Akad kredit dan SPK.
 * @param {{ akadService: import('../services/akadService.js').default }} services
 */
function createAkadController({ akadService }) {
  return {
    async schedule(req, res) {
      return created(res, await akadService.scheduleAkad({ actor: req.user, applicationsId: req.params.id, ...req.body }));
    },

    async update(req, res) {
      const { action, ...input } = req.body;
      const result = action === AKAD_ACTION.COMPLETE
        ? await akadService.completeAkad({ actor: req.user, applicationsId: req.params.id })
        : await akadService.rescheduleAkad({ actor: req.user, applicationsId: req.params.id, ...input });
      return ok(res, result);
    },

    async detail(req, res) {
      return ok(res, await akadService.getAkad({ actor: req.user, applicationsId: req.params.id }));
    },

    /** Pola sama dengan GET .../documents/:docId/file. */
    async creditLetter(req, res) {
      const { stream, mimeType, fileName } = await akadService.downloadCreditLetter({
        actor: req.user,
        applicationsId: req.params.id,
      });
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')}"`);
      // Berisi data pribadi: proxy/CDN tidak boleh menyimpan salinannya.
      res.setHeader('Cache-Control', 'private, no-store');
      stream.on('error', (error) => res.destroy(error));
      return stream.pipe(res);
    },
  };
}

export { createAkadController };
