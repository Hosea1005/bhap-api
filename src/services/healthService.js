

class HealthService {
  /**
   * @param {{
   *   dashboard: import('../repositories/dashboardRepository.js').default
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }

  /**
 * Membuktikan koneksi database benar-benar hidup, bukan hanya proses Node.
 *
 * Dipakai FE dan Mobile untuk membedakan "API mati" dari "endpoint saya salah"
 * -- pertanyaan yang akan muncul berkali-kali selama integrasi.
 */
  async checkHealth() {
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

export default HealthService;
