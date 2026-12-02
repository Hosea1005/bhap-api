'use strict';

class GetDashboardPipeline {
  /**
   * @param {{
   *   dashboard: import('../../../domain/repositories').DashboardRepository
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }
  async execute() {
    return this.dashboard.pipeline();
  }
}

module.exports = GetDashboardPipeline;
