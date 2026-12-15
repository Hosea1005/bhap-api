import { NotFoundError } from '../errors/index.js';
import { distanceKm, hasCoordinates } from '../rules/geo.js';

/** Kantor cabang pemroses (D1-D3). */
class BranchService {
  /**
   * @param {{
   *   branches: import('../repositories/branchRepository.js').default,
   *   properties?: import('../repositories/propertyRepository.js').default
   * }} deps
   */
  constructor({ branches, properties }) {
    this.branches = branches;
    this.properties = properties;
  }

  /**
   * D1. includeInactive hanya berlaku untuk ADMIN; selain itu diabaikan.
   *
   * A2: dengan propertiesId (atau latitude+longitude) setiap cabang membawa
   * distanceKm (garis lurus) dan daftar diurutkan dari yang terdekat; cabang
   * tanpa koordinat di akhir dengan distanceKm null. Tanpa titik asal,
   * distanceKm tidak ikut dan urutannya tetap per nama.
   */
  async listBranches({ city, q, includeInactive, pageSize, propertiesId, latitude, longitude, actor }) {
    const limit = pageSize ?? 100;
    const filter = { city, q, includeInactive: Boolean(actor?.isAdmin()) && Boolean(includeInactive) };

    const origin = await this.#origin({ propertiesId, latitude, longitude });
    if (origin === undefined) return this.branches.list({ ...filter, limit });

    // Diurutkan sebelum dipotong, jadi yang terdekat tidak ikut terpotong.
    const all = await this.branches.list({ ...filter, limit: null });
    return all
      .map((branch) => ({ ...branch, distanceKm: distanceKm(origin, branch) }))
      .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  /** Titik asal jarak: undefined = tidak diminta; null = diminta tapi properti tanpa koordinat. */
  async #origin({ propertiesId, latitude, longitude }) {
    if (latitude !== undefined && longitude !== undefined) return { latitude, longitude };
    if (!propertiesId || !this.properties) return undefined;
    const property = await this.properties.findById(propertiesId);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');
    return hasCoordinates(property) ? { latitude: property.latitude, longitude: property.longitude } : null;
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
