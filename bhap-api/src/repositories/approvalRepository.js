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
          'approvalsId', 'applicationsId', 'reviewerId', 'action', 'notes', 'approvedAmount',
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

  /** Keputusan terakhir, atau null. */
  async findLatestByApplication(applicationsId) {
    const items = await this.listByApplication(applicationsId);
    return items.at(-1) ?? null;
  }
}

export default ApprovalRepository;
