'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class SimulationRepository {
  async create(data, tx) { abstractMethod('SimulationRepository', 'create'); }
  async listByUser(appUsersId, filter, page) { abstractMethod('SimulationRepository', 'listByUser'); }
  async remove(id, appUsersId, tx) { abstractMethod('SimulationRepository', 'remove'); }
}

module.exports = SimulationRepository;
