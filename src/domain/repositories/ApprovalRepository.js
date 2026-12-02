'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class ApprovalRepository {
  async create(data, tx) { abstractMethod('ApprovalRepository', 'create'); }
  async listByApplication(applicationsId) { abstractMethod('ApprovalRepository', 'listByApplication'); }
}

module.exports = ApprovalRepository;
