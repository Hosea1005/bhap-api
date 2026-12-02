'use strict';

/**
 * Dashboard.
 *
 * Ketiganya hanya membaca view laporan yang sudah ada di 05-laporan.sql.
 * Tidak ada agregasi yang disusun ulang di JavaScript: view-nya sudah
 * menyaring data UJI dan sudah menangani pembagian nol.
 */

const GetDashboardSummary = require('./GetDashboardSummary');
const GetDashboardByCity = require('./GetDashboardByCity');
const GetDashboardPipeline = require('./GetDashboardPipeline');

module.exports = {
  GetDashboardSummary,
  GetDashboardByCity,
  GetDashboardPipeline,
};
