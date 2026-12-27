import { ATTENTION_TYPE } from '../constants.js';

// Rute halaman admin (D) untuk setiap jenis perhatian. Handoff menyarankan
// klien memetakan sendiri dari type; link tetap dikirim untuk kompatibilitas.
const ATTENTION_LINKS = Object.freeze({
  [ATTENTION_TYPE.PROPERTY_NO_PHOTO]: '/admin/properti',
  [ATTENTION_TYPE.PROPERTY_DRAFT]: '/admin/properti',
  [ATTENTION_TYPE.NO_ACTIVE_RATE]: '/admin/parameter',
  [ATTENTION_TYPE.PKS_EXPIRED]: '/admin/developer',
  [ATTENTION_TYPE.PARAMETER_CHANGED]: '/admin/audit',
  [ATTENTION_TYPE.NO_ACTIVE_APPROVER]: '/admin/pengguna',
  [ATTENTION_TYPE.NO_ACTIVE_CREDIT_ADMIN]: '/admin/pengguna',
});

/**
 * Batas cabang (35 §6): petugas cabang hanya melihat cabangnya, dari akun,
 * bukan dari query. null = petugas tanpa cabang (tidak ada data).
 * ADMIN (atau tanpa actor) memakai branchesId dari query bila ada.
 */
function scopeFor(actor, requested) {
  if (actor?.isBranchOfficer?.()) return actor.branchesId ?? null;
  return requested;
}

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

  /** @param {{actor?: object, from?: string, to?: string, branchesId?: number}} [filter] */
  async getDashboardSummary({ actor, from, to, branchesId } = {}) {
    const summary = await this.dashboard.summary({ from, to, branchesId: scopeFor(actor, branchesId) });
    return { ...summary, period: { from: from ?? null, to: to ?? null } };
  }

  async getDashboardByCity({ actor } = {}) {
    return this.dashboard.byCity({ branchesId: scopeFor(actor, undefined) });
  }

  async getDashboardByBranch({ actor } = {}) {
    return this.dashboard.byBranch({ branchesId: scopeFor(actor, undefined) });
  }

  /** Hanya jenis yang jumlahnya lebih dari nol. */
  async getDashboardAttention() {
    const counts = await this.dashboard.attentionCounts();
    return Object.values(ATTENTION_TYPE)
      .filter((type) => counts[type] > 0)
      .map((type) => ({ type, count: counts[type], link: ATTENTION_LINKS[type] }));
  }

  /** STAFF hanya melihat cabangnya; ADMIN melihat semua cabang. */
  async getDashboardPipeline({ actor } = {}) {
    return this.dashboard.pipeline({ branchesId: scopeFor(actor, undefined) });
  }
}

export default DashboardService;
