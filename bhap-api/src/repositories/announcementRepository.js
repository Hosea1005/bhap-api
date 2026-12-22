import { ServiceUnavailableError } from '../errors/index.js';
import logger from '../utils/logger.js';

/** Nama koleksi; juga dipakai aplikasi dan firebase/firestore.rules. */
const COLLECTION = 'announcements';

const FIELDS = ['title', 'body', 'category', 'isPinned', 'isActive', 'publishedAt', 'expiresAt', 'createdAt', 'updatedAt'];

const UNAVAILABLE = 'Pengumuman sedang tidak bisa diakses. Coba lagi beberapa saat lagi.';
const NOT_CONFIGURED = 'Fitur pengumuman belum dikonfigurasi (FIREBASE_SERVICE_ACCOUNT_FILE).';

function toAnnouncement(document) {
  return {
    announcementId: document.id,
    title: document.title ?? '',
    body: document.body ?? '',
    category: document.category ?? 'INFO',
    isPinned: document.isPinned === true,
    isActive: document.isActive === true,
    publishedAt: document.publishedAt ?? null,
    expiresAt: document.expiresAt ?? null,
    createdAt: document.createdAt ?? null,
    updatedAt: document.updatedAt ?? null,
  };
}

/** Hanya field yang dikenal yang ditulis ke Firestore. */
function pick(data) {
  return Object.fromEntries(FIELDS.filter((key) => data[key] !== undefined).map((key) => [key, data[key]]));
}

/**
 * Koleksi `announcements` di Cloud Firestore. Pengumuman HANYA disimpan di
 * sini, tidak di Oracle: aplikasi membacanya langsung secara real-time.
 *
 * Dokumen tidak memuat data pribadi (siapa admin pembuatnya hanya tercatat
 * di log), karena siapa pun boleh membaca pengumuman yang aktif.
 */
class AnnouncementRepository {
  #firestore;

  /** @param {{ firestore: import('../integrations/firebase/FirestoreClient.js').default | null }} deps */
  constructor({ firestore }) {
    this.#firestore = firestore;
  }

  get isConfigured() {
    return this.#firestore !== null;
  }

  async list() {
    const documents = await this.#run('list', (db) => db.list(COLLECTION));
    return documents.map(toAnnouncement);
  }

  async findById(id) {
    const document = await this.#run('get', (db) => db.get(COLLECTION, id));
    return document ? toAnnouncement(document) : null;
  }

  async create(data) {
    return toAnnouncement(await this.#run('create', (db) => db.create(COLLECTION, pick(data))));
  }

  /** @returns {Promise<object|null>} null bila tidak ada */
  async update(id, data) {
    const document = await this.#run('update', (db) => db.update(COLLECTION, id, pick(data)));
    return document ? toAnnouncement(document) : null;
  }

  /** @returns {Promise<boolean>} false bila tidak ada */
  async remove(id) {
    return this.#run('remove', (db) => db.remove(COLLECTION, id));
  }

  /** Gangguan Firestore (jaringan, izin, kuota) -> 503, detailnya di log. */
  async #run(operation, fn) {
    if (!this.#firestore) throw new ServiceUnavailableError(NOT_CONFIGURED);
    try {
      return await fn(this.#firestore);
    } catch (error) {
      logger.error({ err: error, operation, collection: COLLECTION }, 'firestore: permintaan gagal');
      throw new ServiceUnavailableError(UNAVAILABLE);
    }
  }
}

export { COLLECTION as ANNOUNCEMENT_COLLECTION };
export default AnnouncementRepository;
