'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

/** Membaca view laporan di 05-laporan.sql, bukan menyusun agregat sendiri. */
class DashboardRepository {
  async summary(period) { abstractMethod('DashboardRepository', 'summary'); }
  async byCity() { abstractMethod('DashboardRepository', 'byCity'); }
  async pipeline() { abstractMethod('DashboardRepository', 'pipeline'); }
  async ping() { abstractMethod('DashboardRepository', 'ping'); }
}

module.exports = DashboardRepository;
