'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class RateRepository {
  async findById(id, tx) { abstractMethod('RateRepository', 'findById'); }
  async list(filter, page) { abstractMethod('RateRepository', 'list'); }
  async create(data, tx) { abstractMethod('RateRepository', 'create'); }
  async update(id, patch, tx) { abstractMethod('RateRepository', 'update'); }
}

module.exports = RateRepository;
