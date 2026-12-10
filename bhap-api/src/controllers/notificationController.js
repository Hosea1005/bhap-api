import { ok, noContent, paginated, readPagination } from '../presenters/response.js';

/**
 * @param {{
 *   notificationService: import('../services/notificationService.js').default
 * }} services
 */
function createNotificationController({ notificationService }) {
  return {
    async listNotifications(req, res) {
      const page = readPagination(req.query);
      const result = await notificationService.listNotifications({
        actor: req.user,
        unread: req.query.unread,
        page,
      });
      return paginated(res, result, page);
    },

    async unreadCount(req, res) {
      return ok(res, await notificationService.countUnread({ actor: req.user }));
    },

    async markRead(req, res) {
      await notificationService.markRead({ actor: req.user, id: req.params.id });
      return noContent(res);
    },

    async markAllRead(req, res) {
      await notificationService.markAllRead({ actor: req.user });
      return noContent(res);
    },
  };
}

export { createNotificationController };
