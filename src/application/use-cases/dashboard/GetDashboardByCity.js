'use strict';

class GetDashboardByCity {
  /**
   * @param {{
   *   dashboard: import('../../../domain/repositories').DashboardRepository
   * }} deps
   */
  constructor({ dashboard }) {
    this.dashboard = dashboard;
  }
  async execute() {
    return this.dashboard.byCity();
  }
}

module.exports = GetDashboardByCity;
