'use strict';

const BaseRepository = require('../../database/oracle/BaseRepository');
const { toCamel } = require('../../database/oracle/mapper');
const { ApprovalRepository } = require('../../../domain/repositories');

class OracleApprovalRepository extends ApprovalRepository {
  #db = new BaseRepository();

  async create({ applicationsId, reviewerId, action, notes }, tx) {
    await this.#db.write(
      `INSERT INTO gry_approvals (applications_id, reviewer_id, action, notes)
       VALUES (:applicationsId, :reviewerId, :action, :notes)`,
      { applicationsId, reviewerId, action, notes: notes ?? null },
      tx
    );
  }

  async listByApplication(applicationsId) {
    const result = await this.#db.read(
      `SELECT v.approvals_id, v.applications_id, v.reviewer_id, v.action,
              v.notes, v.created_at,
              u.name AS reviewer_name
         FROM gry_approvals v
         JOIN gry_app_users u ON u.app_users_id = v.reviewer_id
        WHERE v.applications_id = :applicationsId
        ORDER BY v.created_at ASC, v.approvals_id ASC`,
      { applicationsId }
    );
    return BaseRepository.all(result, toCamel);
  }
}

module.exports = OracleApprovalRepository;
