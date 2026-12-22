import { NotFoundError } from '../errors/index.js';
import { isAnnouncementVisible, compareAnnouncements } from '../rules/announcement.js';
import logger from '../utils/logger.js';

/**
 * Pengumuman untuk nasabah, disimpan di Cloud Firestore.
 *
 * Alurnya:
 *   ADMIN -> bhap-api -> Firestore  (aplikasi yang sedang terbuka langsung
 *                                    menerima lewat listener real-time)
 *         -> outbox -> RabbitMQ -> notification-service -> push FCM ke topik
 *            "announcements" (HP yang aplikasinya tertutup)
 *
 * Push bersifat tambahan: kalau gagal dicatat, pengumuman tetap tersimpan
 * dan respons memberi tahu lewat pushQueued: false.
 */
class AnnouncementService {
  /**
   * @param {{
   *   announcements: import('../repositories/announcementRepository.js').default,
   *   outbox: import('../repositories/outboxRepository.js').default,
   *   now?: () => Date
   * }} deps
   */
  constructor({ announcements, outbox, now = () => new Date() }) {
    this.announcements = announcements;
    this.outbox = outbox;
    this.now = now;
  }

  /** Publik: yang aktif dan belum kedaluwarsa. ADMIN + includeInactive: semua. */
  async listAnnouncements({ actor, includeInactive = false }) {
    const items = await this.announcements.list();
    const all = includeInactive && actor?.isAdmin?.();
    const now = this.now();
    return items.filter((item) => all || isAnnouncementVisible(item, now)).sort(compareAnnouncements);
  }

  /** Yang tidak tampil untuk publik dijawab 404, sama seperti yang tidak ada. */
  async getAnnouncement({ id, actor }) {
    const found = await this.announcements.findById(id);
    if (!found || (!actor?.isAdmin?.() && !isAnnouncementVisible(found, this.now()))) {
      throw new NotFoundError('Pengumuman tidak ditemukan.');
    }
    return found;
  }

  async createAnnouncement({ actor, notify = true, ...data }) {
    const now = this.now();
    const isActive = data.isActive ?? true;
    const created = await this.announcements.create({
      title: data.title,
      body: data.body,
      category: data.category ?? 'INFO',
      isPinned: data.isPinned ?? false,
      isActive,
      expiresAt: data.expiresAt ?? null,
      // Waktu pertama kali tampil; null selama belum pernah diaktifkan.
      publishedAt: isActive ? now : null,
      createdAt: now,
      updatedAt: null,
    });
    logger.info({ announcementId: created.announcementId, appUsersId: actor?.appUsersId }, 'pengumuman dibuat');
    return { ...created, pushQueued: await this.#announce(created, notify) };
  }

  /** notify: true mengirim push lagi, mis. saat pengumuman nonaktif baru diaktifkan. */
  async updateAnnouncement({ id, actor, notify = false, ...patch }) {
    const found = await this.announcements.findById(id);
    if (!found) throw new NotFoundError('Pengumuman tidak ditemukan.');

    const now = this.now();
    const changes = { ...patch, updatedAt: now };
    if (patch.isActive === true && !found.publishedAt) changes.publishedAt = now;

    const updated = await this.announcements.update(id, changes);
    if (!updated) throw new NotFoundError('Pengumuman tidak ditemukan.');
    logger.info({ announcementId: id, appUsersId: actor?.appUsersId, fields: Object.keys(patch) }, 'pengumuman diubah');
    return { ...updated, pushQueued: await this.#announce(updated, notify) };
  }

  async deleteAnnouncement({ id, actor }) {
    if (!(await this.announcements.remove(id))) throw new NotFoundError('Pengumuman tidak ditemukan.');
    logger.info({ announcementId: id, appUsersId: actor?.appUsersId }, 'pengumuman dihapus');
  }

  /** @returns {Promise<boolean>} true bila event push tercatat di outbox */
  async #announce(announcement, notify) {
    if (!notify || !isAnnouncementVisible(announcement, this.now())) return false;
    try {
      await this.outbox.addAnnouncementPublished({
        announcementId: announcement.announcementId,
        title: announcement.title,
        body: announcement.body,
        category: announcement.category,
      });
      return true;
    } catch (error) {
      logger.warn({ err: error, announcementId: announcement.announcementId }, 'push pengumuman gagal dicatat di outbox');
      return false;
    }
  }
}

export default AnnouncementService;
