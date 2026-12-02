'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class ScoreRepository {
  async create(data, tx) { abstractMethod('ScoreRepository', 'create'); }
  async findLatestByApplication(applicationsId) { abstractMethod('ScoreRepository', 'findLatestByApplication'); }
}

module.exports = ScoreRepository;
