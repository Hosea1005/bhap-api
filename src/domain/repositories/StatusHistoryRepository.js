'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class StatusHistoryRepository {
  async create(data, tx) { abstractMethod('StatusHistoryRepository', 'create'); }
  async listByApplication(applicationsId) { abstractMethod('StatusHistoryRepository', 'listByApplication'); }
}

module.exports = StatusHistoryRepository;
