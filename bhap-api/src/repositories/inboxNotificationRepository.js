import BaseRepository from '../database/BaseRepository.js';
import { toCamel, paginationClause, paginationBinds } from '../database/mapper.js';

/**
 * Sisi baca notifikasi in-app (N1-N4). Barisnya dibuat
 * statusHistoryRepository.create bersama perpindahan status.
 */
class InboxNotificationRepository {
  #db = new BaseRepository();

  async search(appUsersId, { unread = false } = {}, page) {
    const where = ['n.app_users_id = :appUsersId'];
    if (unread) where.push('n.read_at IS NULL');
    const clause = where.join(' AND ');

    const total = await this.#db.read(
      `SELECT COUNT(*) AS total FROM gry_inbox_notifications n WHERE ${clause}`,
      { appUsersId }
    );
    const rows = await this.#db.read(
      `SELECT n.notifications_id, n.type, n.title, n.body, n.applications_id,
              a.application_number, n.created_at, n.read_at
         FROM gry_inbox_notifications n
         LEFT JOIN gry_applications a ON a.applications_id = n.applications_id
        WHERE ${clause}
        ORDER BY n.created_at DESC, n.notifications_id DESC
        ${paginationClause()}`,
      { appUsersId, ...paginationBinds(page) }
    );
    return {
      items: BaseRepository.all(rows, (row) => {
        const r = toCamel(row);
        return { ...r, applicationsId: r.applicationsId ?? null, applicationNumber: r.applicationNumber ?? null, readAt: r.readAt ?? null };
      }),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  async countUnread(appUsersId) {
    const result = await this.#db.read(
      `SELECT COUNT(*) AS total FROM gry_inbox_notifications
        WHERE app_users_id = :appUsersId AND read_at IS NULL`,
      { appUsersId }
    );
    return Number(toCamel(result.rows[0]).total);
  }

  /** @returns {Promise<number>} 0 bila tidak ada atau bukan milik pengguna. */
  async markRead(id, appUsersId) {
    const result = await this.#db.write(
      `UPDATE gry_inbox_notifications
          SET read_at = COALESCE(read_at, SYSTIMESTAMP)
        WHERE notifications_id = :id AND app_users_id = :appUsersId`,
      { id, appUsersId }
    );
    return result.rowsAffected ?? 0;
  }

  async markAllRead(appUsersId) {
    await this.#db.write(
      `UPDATE gry_inbox_notifications SET read_at = SYSTIMESTAMP
        WHERE app_users_id = :appUsersId AND read_at IS NULL`,
      { appUsersId }
    );
  }
}

export default InboxNotificationRepository;
