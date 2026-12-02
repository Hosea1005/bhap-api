'use strict';

const { NotFoundError, BusinessRuleError } = require('../../../domain/errors');
const { PROPERTY_STATUS } = require('../../../domain/constants');

class SetPropertyStatus {
  /**
   * @param {{
   *   properties: import('../../../domain/repositories').PropertyRepository
   * }} deps
   */
  constructor({ properties }) { this.properties = properties; }
  async execute({ id, status }) {
    const found = await this.properties.findById(id);
    if (!found) throw new NotFoundError('Properti tidak ditemukan.');

    // Menonaktifkan properti sama efeknya dengan menghapusnya dari showcase,
    // jadi penjagaannya sama.
    if (status === PROPERTY_STATUS.INACTIVE) {
      const { activeApplications } = await this.properties.findUsage(id);
      if (activeApplications > 0) {
        throw new BusinessRuleError(
          'Properti masih terkait pengajuan KPR aktif, jadi tidak bisa dinonaktifkan.',
          { activeApplications }
        );
      }
    }

    return this.properties.setStatus(id, status);
  }
}

module.exports = SetPropertyStatus;
