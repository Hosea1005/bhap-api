import BaseRepository from '../database/BaseRepository.js';
import { plain, toDateOnly, parseJsonColumn } from '../database/mapper.js';
import { AppUser, Approval } from '../database/models/index.js';
import { toDate } from '../database/sql.js';
import pii from '../database/pii.js';

function toApproval(row) {
  const { reviewer, ...r } = plain(row);
  return {
    approvalsId: r.approvalsId,
    applicationsId: r.applicationsId,
    reviewerId: r.reviewerId,
    reviewerName: pii().decrypt(reviewer?.name ?? null),
    action: r.action,
    // Baris sebelum sql/20 terisi STAFF lewat DEFAULT.
    actorRole: r.actorRole ?? 'STAFF',
    notes: r.notes ?? null,
    approvedAmount: r.approvedAmount ?? null,
    approvedInstallment: r.approvedInstallment ?? null,
    suggestions: parseJsonColumn(r.suggestionsJson, null),
    requestedDocs: parseJsonColumn(r.requestedDocsJson, null),
    dueDate: toDateOnly(r.dueDate),
    createdAt: r.createdAt,
  };
}

class ApprovalRepository {
  #db = new BaseRepository();

  async create(data, tx) {
    await this.#db.run(() =>
      Approval.create(
        {
          applicationsId: data.applicationsId,
          reviewerId: data.reviewerId,
          action: data.action,
          actorRole: data.actorRole ?? 'STAFF',
          notes: data.notes ?? null,
          approvedAmount: data.approvedAmount ?? null,
          approvedInstallment: data.approvedInstallment ?? null,
          suggestionsJson: data.suggestions ? JSON.stringify(data.suggestions) : null,
          requestedDocsJson: data.requestedDocs ? JSON.stringify(data.requestedDocs) : null,
          dueDate: toDate(data.dueDate),
        },
        BaseRepository.options(tx)
      )
    );
  }

  async listByApplication(applicationsId) {
    const rows = await this.#db.run(() =>
      Approval.findAll({
        attributes: [
          'approvalsId', 'applicationsId', 'reviewerId', 'action', 'actorRole', 'notes', 'approvedAmount',
          'approvedInstallment', 'suggestionsJson', 'requestedDocsJson', 'dueDate', 'createdAt',
        ],
        // INNER JOIN: setiap keputusan punya peninjau.
        include: [{ model: AppUser, as: 'reviewer', attributes: ['name'], required: true }],
        where: { applicationsId },
        order: [['createdAt', 'ASC'], ['approvalsId', 'ASC']],
        raw: true,
        nest: true,
      })
    );
    return rows.map(toApproval);
  }

  /** Baris terakhir (rekomendasi atau keputusan siapa pun), atau null. */
  async findLatestByApplication(applicationsId) {
    const items = await this.listByApplication(applicationsId);
    return items.at(-1) ?? null;
  }

  /**
   * Rekomendasi analis terakhir (STAFF + APPROVE), atau null. Dasar cek
   * SAME_REVIEWER: dibandingkan id pengguna, bukan role.
   */
  async findLatestRecommendation(applicationsId, tx) {
    const row = await this.#db.run(() =>
      Approval.findOne({
        attributes: ['approvalsId', 'reviewerId', 'createdAt'],
        where: { applicationsId, actorRole: 'STAFF', action: 'APPROVE' },
        order: [['createdAt', 'DESC'], ['approvalsId', 'DESC']],
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    return row ? { approvalsId: row.approvalsId, reviewerId: row.reviewerId, createdAt: row.createdAt } : null;
  }
}

export default ApprovalRepository;
