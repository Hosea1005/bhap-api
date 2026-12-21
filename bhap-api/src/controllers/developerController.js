import path from 'node:path';

import { ok, created, list, noContent, paginated, readPagination } from '../presenters/response.js';
import { presentDeveloper } from '../presenters/developer.js';

/**
 * @param {{
 *   developerService: import('../services/developerService.js').default
 * }} services
 */
function createDeveloperController({ developerService }) {
  return {
    async listDevelopers(req, res) {
      const page = readPagination(req.query);
      const result = await developerService.listDevelopers({ page, actor: req.user });
      const items = result.items.map((item) => presentDeveloper(req.baseUrl, item));
      // Varian publik: daftar pendek tanpa meta.
      if (result.public) return list(res, items);
      return paginated(res, { ...result, items }, page);
    },

    async getDeveloper(req, res) {
      const developer = await developerService.getDeveloper({ id: req.params.id });
      return ok(res, presentDeveloper(req.baseUrl, developer));
    },

    async createDeveloper(req, res) {
      return created(res, presentDeveloper(req.baseUrl, await developerService.createDeveloper(req.body)));
    },

    async updateDeveloper(req, res) {
      const developer = await developerService.updateDeveloper({ id: req.params.id, ...req.body });
      return ok(res, presentDeveloper(req.baseUrl, developer));
    },

    async setLogo(req, res) {
      const developer = await developerService.setLogo({ id: req.params.id, file: req.uploadedFile });
      return ok(res, presentDeveloper(req.baseUrl, developer));
    },

    async removeLogo(req, res) {
      await developerService.removeLogo({ id: req.params.id });
      return noContent(res);
    },

    async logoFile(req, res) {
      const { stream, storageKey } = await developerService.getLogoFile({ id: req.params.id });
      res.type(path.extname(storageKey));
      // Sama dengan foto listing: publik dan boleh dimuat dari origin web.
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      stream.on('error', (error) => res.destroy(error));
      return stream.pipe(res);
    },
  };
}

export { createDeveloperController };
