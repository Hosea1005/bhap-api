'use strict';

/**
 * Pengajuan KPR: dibuat, dicari, dibaca, dan ditelusuri.
 * Verifikasi dokumen, scoring, dan keputusan ada di folder documents/, scoring/, decisions/.
 */

const CreateApplication = require('./CreateApplication');
const SearchApplications = require('./SearchApplications');
const GetApplicationDetail = require('./GetApplicationDetail');
const GetApplicationTimeline = require('./GetApplicationTimeline');

module.exports = {
  CreateApplication,
  SearchApplications,
  GetApplicationDetail,
  GetApplicationTimeline,
};
