'use strict';

/**
 * Dashboard dan health check.
 *
 * Ketiganya hanya membaca view laporan yang sudah ada di 05-laporan.sql.
 * Tidak ada agregasi yang disusun ulang di JavaScript: view-nya sudah
 * menyaring data UJI dan sudah menangani pembagian nol.
 */

class GetDashboardSummary {
  /**
   * @param {{
   *   dashboard: import('../../domain/ports').DashboardRepository
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }
  async execute() {
    return this.dashboard.summary();
  }
}

class GetDashboardByCity {
  /**
   * @param {{
   *   dashboard: import('../../domain/ports').DashboardRepository
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }
  async execute() {
    return this.dashboard.byCity();
  }
}

class GetDashboardPipeline {
  /**
   * @param {{
   *   dashboard: import('../../domain/ports').DashboardRepository
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }
  async execute() {
    return this.dashboard.pipeline();
  }
}

/**
 * Membuktikan koneksi database benar-benar hidup, bukan hanya proses Node.
 *
 * Dipakai FE dan Mobile untuk membedakan "API mati" dari "endpoint saya salah"
 * -- pertanyaan yang akan muncul berkali-kali selama integrasi.
 */
class CheckHealth {
  /**
   * @param {{
   *   dashboard: import('../../domain/ports').DashboardRepository
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }

  async execute() {
    try {
      const { responseMs } = await this.dashboard.ping();
      return { status: 'ok', database: 'up', responseMs, time: new Date().toISOString() };
    } catch (error) {
      // Tidak melempar: health check yang melempar akan tampil sebagai 500
      // tanpa keterangan, padahal justru keterangan itu yang dicari.
      return {
        status: 'degraded',
        database: 'down',
        reason: error.message,
        time: new Date().toISOString(),
      };
    }
  }
}

module.exports = {
  GetDashboardSummary,
  GetDashboardByCity,
  GetDashboardPipeline,
  CheckHealth,
};
