'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class DeveloperRepository {
  async findById(id, tx) { abstractMethod('DeveloperRepository', 'findById'); }
  async list(page) { abstractMethod('DeveloperRepository', 'list'); }
  async create(data, tx) { abstractMethod('DeveloperRepository', 'create'); }
  async update(id, patch, tx) { abstractMethod('DeveloperRepository', 'update'); }
}

module.exports = DeveloperRepository;
