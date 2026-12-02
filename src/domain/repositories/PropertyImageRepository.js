'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class PropertyImageRepository {
  async findById(id, tx) { abstractMethod('PropertyImageRepository', 'findById'); }
  async listByProperty(propertiesId) { abstractMethod('PropertyImageRepository', 'listByProperty'); }
  async create(data, tx) { abstractMethod('PropertyImageRepository', 'create'); }
  async clearPrimary(propertiesId, tx) { abstractMethod('PropertyImageRepository', 'clearPrimary'); }
  async setPrimary(imageId, tx) { abstractMethod('PropertyImageRepository', 'setPrimary'); }
  async remove(imageId, tx) { abstractMethod('PropertyImageRepository', 'remove'); }
  async removeByProperty(propertiesId, tx) { abstractMethod('PropertyImageRepository', 'removeByProperty'); }
}

module.exports = PropertyImageRepository;
