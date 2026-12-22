import { ok, created, noContent, list } from '../presenters/response.js';
import { presentAnnouncement } from '../presenters/announcement.js';

/**
 * @param {{ announcementService: import('../services/announcementService.js').default }} services
 */
function createAnnouncementController({ announcementService }) {
  const view = (req, item) => presentAnnouncement(item, { admin: Boolean(req.user?.isAdmin?.()) });

  return {
    async listAnnouncements(req, res) {
      const items = await announcementService.listAnnouncements({ ...req.query, actor: req.user });
      return list(res, items.map((item) => view(req, item)));
    },

    async getAnnouncement(req, res) {
      return ok(res, view(req, await announcementService.getAnnouncement({ id: req.params.id, actor: req.user })));
    },

    async createAnnouncement(req, res) {
      return created(res, view(req, await announcementService.createAnnouncement({ ...req.body, actor: req.user })));
    },

    async updateAnnouncement(req, res) {
      const updated = await announcementService.updateAnnouncement({ id: req.params.id, ...req.body, actor: req.user });
      return ok(res, view(req, updated));
    },

    async deleteAnnouncement(req, res) {
      await announcementService.deleteAnnouncement({ id: req.params.id, actor: req.user });
      return noContent(res);
    },
  };
}

export { createAnnouncementController };
