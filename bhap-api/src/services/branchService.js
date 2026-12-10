import { NotFoundError } from '../errors/index.js';

/** Kantor cabang pemroses (D1-D3). */
class BranchService {
  /**
   * @param {{
   *   branches: import('../repositories/branchRepository.js').default
   * }} deps
   */
  constructor({ branches }) {
    this.branches = branches;
  }

  /** D1. includeInactive hanya berlaku untuk ADMIN; selain itu diabaikan. */
  async listBranches({ city, q, includeInactive, pageSize, actor }) {
    return this.branches.list({
      city,
      q,
      includeInactive: Boolean(actor?.isAdmin()) && Boolean(includeInactive),
      limit: pageSize ?? 100,
    });
  }

  async createBranch(data) {
    return this.branches.create(data);
  }

  async updateBranch({ id, ...patch }) {
    const found = await this.branches.findById(id);
    if (!found) throw new NotFoundError('Cabang tidak ditemukan.');
    return this.branches.update(id, patch);
  }
}

export default BranchService;
