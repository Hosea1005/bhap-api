import { NotFoundError } from '../errors/index.js';
import { assertTenorRange } from './shared/assertTenorRange.js';

class RateService {
  /**
   * @param {{
   *   rates: import('../repositories/rateRepository.js').default
   * }} deps
   */
  constructor({ rates }) {
    this.rates = rates;
  }

  async listRates({ includeInactive, actor, page }) {
    // Produk yang sudah dicabut hanya boleh dilihat ADMIN.
    return this.rates.list(
      { includeInactive: Boolean(actor?.isAdmin()) && Boolean(includeInactive) },
      page
    );
  }

  async getRate({ id }) {
    const found = await this.rates.findById(id);
    if (!found) throw new NotFoundError('Produk bunga tidak ditemukan.');
    return found;
  }

  async createRate(data) {
    assertTenorRange(data.minTenorMonths, data.maxTenorMonths);
    return this.rates.create(data);
  }

  async updateRate({ id, ...patch }) {
    const current = await this.rates.findById(id);
    if (!current) throw new NotFoundError('Produk bunga tidak ditemukan.');

    // Diperiksa terhadap nilai gabungan, bukan hanya yang dikirim: PATCH yang
    // hanya mengubah min_tenor tetap bisa membuatnya melewati max_tenor lama.
    assertTenorRange(
      patch.minTenorMonths ?? current.minTenorMonths,
      patch.maxTenorMonths ?? current.maxTenorMonths
    );

    // Mengubah interestRate di sini tidak menyentuh pengajuan yang berjalan:
    // nilainya sudah dibekukan di interest_rate_snapshot.
    return this.rates.update(id, patch);
  }
}

export default RateService;
