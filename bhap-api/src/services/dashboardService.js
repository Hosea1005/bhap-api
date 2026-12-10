import { ATTENTION_TYPE } from '../constants.js';

// Rute halaman admin (D) untuk setiap jenis perhatian. Handoff menyarankan
// klien memetakan sendiri dari type; link tetap dikirim untuk kompatibilitas.
const ATTENTION_LINKS = Object.freeze({
  [ATTENTION_TYPE.PROPERTY_NO_PHOTO]: '/admin/properti',
  [ATTENTION_TYPE.PROPERTY_DRAFT]: '/admin/properti',
  [ATTENTION_TYPE.NO_ACTIVE_RATE]: '/admin/parameter',
  [ATTENTION_TYPE.PKS_EXPIRED]: '/admin/developer',
  [ATTENTION_TYPE.PARAMETER_CHANGED]: '/admin/audit',
});

/** Dashboard petugas dan admin (O1-O4). */
class DashboardService {
  /**
   * @param {{
   *   dashboard: import('../repositories/dashboardRepository.js').default
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }

  /** @param {{from?: string, to?: string, branchesId?: number}} [filter] */
  async getDashboardSummary({ from, to, branchesId } = {}) {
    const summary = await this.dashboard.summary({ from, to, branchesId });
    return { ...summary, period: { from: from ?? null, to: to ?? null } };
  }

  async getDashboardByCity() {
    return this.dashboard.byCity();
  }

  async getDashboardByBranch() {
    return this.dashboard.byBranch();
  }

  /** Hanya jenis yang jumlahnya lebih dari nol. */
  async getDashboardAttention() {
    const counts = await this.dashboard.attentionCounts();
    return Object.values(ATTENTION_TYPE)
      .filter((type) => counts[type] > 0)
      .map((type) => ({ type, count: counts[type], link: ATTENTION_LINKS[type] }));
  }

  async getDashboardPipeline() {
    return this.dashboard.pipeline();
  }
}

export default DashboardService;
