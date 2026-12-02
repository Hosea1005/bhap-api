'use strict';

class GetDashboardSummary {
  /**
   * @param {{
   *   dashboard: import('../../../domain/repositories').DashboardRepository
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }
  /** @param {{from?: string, to?: string}} [period] */
  async execute({ from, to } = {}) {
    const summary = await this.dashboard.summary({ from, to });
    return { ...summary, period: { from: from ?? null, to: to ?? null } };
  }
}

module.exports = GetDashboardSummary;
