import { NotFoundError } from '../errors/index.js';

class DeveloperService {
  /**
   * @param {{
   *   developers: import('../repositories/developerRepository.js').default
   * }} deps
   */
  constructor({ developers }) {
    this.developers = developers;
  }

  async listDevelopers({ page }) { return this.developers.list(page); }

  async getDeveloper({ id }) {
    const found = await this.developers.findById(id);
    if (!found) throw new NotFoundError('Developer tidak ditemukan.');
    return found;
  }

  async createDeveloper(data) { return this.developers.create(data); }

  async updateDeveloper({ id, ...patch }) {
    const found = await this.developers.findById(id);
    if (!found) throw new NotFoundError('Developer tidak ditemukan.');
    return this.developers.update(id, patch);
  }
}

export default DeveloperService;
