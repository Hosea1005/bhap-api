import { NotFoundError, ConflictError } from '../errors/index.js';
import logger from '../utils/logger.js';

class DeveloperService {
  /**
   * @param {{
   *   developers: import('../repositories/developerRepository.js').default,
   *   fileStorage: import('../integrations/storage/FileStorage.js').default
   * }} deps
   */
  constructor({ developers, fileStorage }) {
    this.developers = developers;
    this.fileStorage = fileStorage;
  }

  /**
   * E1. Publik hanya mendapat {developersId, name, description, logo,
   * propertyCount} tanpa
   * paginasi (daftar pendek untuk filter); STAFF/ADMIN mendapat data lengkap.
   */
  async listDevelopers({ page, actor }) {
    if (!actor?.isStaff?.() && !actor?.isAdmin?.()) {
      return { items: await this.developers.listPublic(), public: true };
    }
    return this.developers.list(page);
  }

  async getDeveloper({ id }) {
    const found = await this.developers.findById(id);
    if (!found) throw new NotFoundError('Developer tidak ditemukan.');
    return found;
  }

  async createDeveloper(data) {
    await this.#assertUniqueName(data.name);
    return this.developers.create(data);
  }

  async updateDeveloper({ id, ...patch }) {
    const found = await this.developers.findById(id);
    if (!found) throw new NotFoundError('Developer tidak ditemukan.');
    if (patch.name) await this.#assertUniqueName(patch.name, id);
    return this.developers.update(id, patch);
  }

  /** Mengganti logo. Berkas lama dihapus setelah baris menunjuk ke yang baru. */
  async setLogo({ id, file }) {
    const found = await this.getDeveloper({ id });
    const saved = await this.fileStorage.save(file.buffer, {
      prefix: `developer-${id}`,
      extension: file.extension,
    });
    let updated;
    try {
      updated = await this.developers.update(id, { logoKey: saved.storageKey });
    } catch (error) {
      await this.#removeFile(saved.storageKey);
      throw error;
    }
    if (found.logoKey) await this.#removeFile(found.logoKey);
    return updated;
  }

  async removeLogo({ id }) {
    const found = await this.getDeveloper({ id });
    if (!found.logoKey) return;
    await this.developers.update(id, { logoKey: null });
    await this.#removeFile(found.logoKey);
  }

  /** Publik, seperti foto listing: hanya kunci yang tercatat sebagai logo. */
  async getLogoFile({ id }) {
    const found = await this.getDeveloper({ id });
    if (!found.logoKey) throw new NotFoundError('Logo developer tidak ditemukan.');
    return { stream: await this.fileStorage.readStream(found.logoKey), storageKey: found.logoKey };
  }

  /** Berkas yatim tidak merugikan pengguna, jadi gagal hapus hanya dicatat. */
  async #removeFile(storageKey) {
    try {
      await this.fileStorage.remove(storageKey);
    } catch (error) {
      logger.warn({ err: error, storageKey }, 'gagal menghapus berkas logo developer');
    }
  }

  async #assertUniqueName(name, exceptId) {
    const existing = await this.developers.findByName(name);
    if (existing && Number(existing.developersId) !== Number(exceptId)) {
      throw new ConflictError('DUPLICATE', 'Nama developer sudah ada.');
    }
  }
}

export default DeveloperService;
