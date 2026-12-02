'use strict';

/** Implementasi Oracle untuk kontrak di domain/repositories. */

const OracleUserRepository = require('./OracleUserRepository');
const OracleDeveloperRepository = require('./OracleDeveloperRepository');
const OracleRateRepository = require('./OracleRateRepository');
const OraclePropertyRepository = require('./OraclePropertyRepository');
const OraclePropertyImageRepository = require('./OraclePropertyImageRepository');
const OracleApplicationRepository = require('./OracleApplicationRepository');
const OracleDocumentRepository = require('./OracleDocumentRepository');
const OracleScoreRepository = require('./OracleScoreRepository');
const OracleStatusHistoryRepository = require('./OracleStatusHistoryRepository');
const OracleApprovalRepository = require('./OracleApprovalRepository');
const OracleSimulationRepository = require('./OracleSimulationRepository');
const OracleDashboardRepository = require('./OracleDashboardRepository');

module.exports = {
  OracleUserRepository,
  OracleDeveloperRepository,
  OracleRateRepository,
  OraclePropertyRepository,
  OraclePropertyImageRepository,
  OracleApplicationRepository,
  OracleDocumentRepository,
  OracleScoreRepository,
  OracleStatusHistoryRepository,
  OracleApprovalRepository,
  OracleSimulationRepository,
  OracleDashboardRepository,
};
