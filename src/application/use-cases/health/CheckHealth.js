'use strict';

/**
 * Membuktikan koneksi database benar-benar hidup, bukan hanya proses Node.
 *
 * Dipakai FE dan Mobile untuk membedakan "API mati" dari "endpoint saya salah"
 * -- pertanyaan yang akan muncul berkali-kali selama integrasi.
 */
class CheckHealth {
  /**
   * @param {{
   *   dashboard: import('../../../domain/repositories').DashboardRepository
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

module.exports = CheckHealth;
