import { NotFoundError, ConflictError } from '../errors/index.js';

class DeveloperService {
  /**
   * @param {{
   *   developers: import('../repositories/developerRepository.js').default
   * }} deps
   */
  constructor({ developers }) {
    this.developers = developers;
  }

  /**
   * E1. Publik hanya mendapat {developersId, name, propertyCount} tanpa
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

  async #assertUniqueName(name, exceptId) {
    const existing = await this.developers.findByName(name);
    if (existing && Number(existing.developersId) !== Number(exceptId)) {
      throw new ConflictError('DUPLICATE', 'Nama developer sudah ada.');
    }
  }
}

export default DeveloperService;
