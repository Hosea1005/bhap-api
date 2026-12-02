'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class UserRepository {
  async findById(id, tx) { abstractMethod('UserRepository', 'findById'); }
  async findByEmail(email) { abstractMethod('UserRepository', 'findByEmail'); }
  async create(user, tx) { abstractMethod('UserRepository', 'create'); }
  async updateProfile(id, patch, tx) { abstractMethod('UserRepository', 'updateProfile'); }
  async updatePassword(id, passwordHash, tx) { abstractMethod('UserRepository', 'updatePassword'); }
  async setActive(id, isActive, tx) { abstractMethod('UserRepository', 'setActive'); }
  async updateRole(id, role, tx) { abstractMethod('UserRepository', 'updateRole'); }
  async search(filter, page) { abstractMethod('UserRepository', 'search'); }
}

module.exports = UserRepository;
