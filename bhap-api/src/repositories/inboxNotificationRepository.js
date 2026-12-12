import BaseRepository from '../database/BaseRepository.js';
import { plain, pageOptions } from '../database/mapper.js';
import { Application, InboxNotification } from '../database/models/index.js';
import { now, literal } from '../database/sql.js';

/**
 * Sisi baca notifikasi in-app (N1-N4). Barisnya dibuat
 * statusHistoryRepository.create bersama perpindahan status.
 */
class InboxNotificationRepository {
  #db = new BaseRepository();

  async search(appUsersId, { unread = false } = {}, page) {
    const where = { appUsersId };
    if (unread) where.readAt = null;

    const total = await this.#db.run(() => InboxNotification.count({ where }));
    const rows = await this.#db.run(() =>
      InboxNotification.findAll({
        attributes: ['notificationsId', 'type', 'title', 'body', 'applicationsId', 'createdAt', 'readAt'],
        include: [{ model: Application, as: 'application', attributes: ['applicationNumber'], required: false }],
        where,
        order: [['createdAt', 'DESC'], ['notificationsId', 'DESC']],
        ...pageOptions(page),
        raw: true,
        nest: true,
      })
    );
    return {
      items: rows.map((row) => {
        const { application, ...r } = plain(row);
        return {
          ...r,
          applicationsId: r.applicationsId ?? null,
          applicationNumber: application?.applicationNumber ?? null,
          readAt: r.readAt ?? null,
        };
      }),
      total,
    };
  }

  async countUnread(appUsersId) {
    return this.#db.run(() => InboxNotification.count({ where: { appUsersId, readAt: null } }));
  }

  /** @returns {Promise<number>} 0 bila tidak ada atau bukan milik pengguna. */
  async markRead(id, appUsersId) {
    const [affected] = await this.#db.run(() =>
      InboxNotification.update(
        // Sudah dibaca: waktu baca pertama dipertahankan.
        { readAt: literal('COALESCE(READ_AT, SYSTIMESTAMP)') },
        { where: { notificationsId: id, appUsersId } }
      )
    );
    return affected;
  }

  async markAllRead(appUsersId) {
    await this.#db.run(() =>
      InboxNotification.update({ readAt: now() }, { where: { appUsersId, readAt: null } })
    );
  }
}

export default InboxNotificationRepository;
