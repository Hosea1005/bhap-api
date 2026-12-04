

/**
 * Dashboard.
 *
 * Ketiganya hanya membaca view laporan yang sudah ada di 05-laporan.sql.
 * Tidak ada agregasi yang disusun ulang di JavaScript: view-nya sudah
 * menyaring data UJI dan sudah menangani pembagian nol.
 */

class DashboardService {
  /**
   * @param {{
   *   dashboard: import('../repositories/dashboardRepository.js').default
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }

  /** @param {{from?: string, to?: string}} [period] */
  async getDashboardSummary({ from, to } = {}) {
    const summary = await this.dashboard.summary({ from, to });
    return { ...summary, period: { from: from ?? null, to: to ?? null } };
  }

  async getDashboardByCity() {
    return this.dashboard.byCity();
  }

  async getDashboardPipeline() {
    return this.dashboard.pipeline();
  }
}

export default DashboardService;
