import { NotFoundError } from '../errors/index.js';

/** Notifikasi in-app nasabah (N1-N4). Selalu dibatasi ke pemiliknya. */
class NotificationService {
  /**
   * @param {{
   *   inboxNotifications: import('../repositories/inboxNotificationRepository.js').default
   * }} deps
   */
  constructor({ inboxNotifications }) {
    this.inboxNotifications = inboxNotifications;
  }

  async listNotifications({ actor, unread, page }) {
    return this.inboxNotifications.search(actor.appUsersId, { unread: Boolean(unread) }, page);
  }

  async countUnread({ actor }) {
    return { count: await this.inboxNotifications.countUnread(actor.appUsersId) };
  }

  /** Milik orang lain dijawab 404, sama seperti id yang tidak ada. */
  async markRead({ actor, id }) {
    const affected = await this.inboxNotifications.markRead(id, actor.appUsersId);
    if (!affected) throw new NotFoundError('Notifikasi tidak ditemukan.');
  }

  async markAllRead({ actor }) {
    await this.inboxNotifications.markAllRead(actor.appUsersId);
  }
}

export default NotificationService;
