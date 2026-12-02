'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class PropertyRepository {
  async findById(id, tx) { abstractMethod('PropertyRepository', 'findById'); }
  async findDetailById(id) { abstractMethod('PropertyRepository', 'findDetailById'); }
  async search(filter, page) { abstractMethod('PropertyRepository', 'search'); }
  async create(data, tx) { abstractMethod('PropertyRepository', 'create'); }
  async update(id, patch, tx) { abstractMethod('PropertyRepository', 'update'); }
  async setStatus(id, status, tx) { abstractMethod('PropertyRepository', 'setStatus'); }
  /** @returns {Promise<{activeApplications: number, applications: number, simulations: number}>} */
  async findUsage(id, tx) { abstractMethod('PropertyRepository', 'findUsage'); }
  async remove(id, tx) { abstractMethod('PropertyRepository', 'remove'); }
}

module.exports = PropertyRepository;
