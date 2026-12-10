import { ServiceUnavailableError } from '../errors/index.js';

class HealthService {
  /**
   * @param {{
   *   dashboard: import('../repositories/dashboardRepository.js').default,
   *   version?: string
   * }} deps
   */
  constructor({ dashboard, version = 'unknown' }) {
    this.dashboard = dashboard;
    this.version = version;
  }

  /**
   * Membuktikan koneksi database benar-benar hidup, bukan hanya proses Node
   * (Q1). Database turun -> 503 SERVICE_UNAVAILABLE. Pesan error Oracle tidak
   * pernah dikirim: isinya menyebut host, user, dan nama service.
   */
  async checkHealth() {
    try {
      await this.dashboard.ping();
    } catch {
      throw new ServiceUnavailableError('Database sedang tidak bisa diakses.');
    }
    return {
      status: 'ok',
      version: this.version,
      services: { database: 'up' },
      time: new Date().toISOString(),
    };
  }
}

export default HealthService;
