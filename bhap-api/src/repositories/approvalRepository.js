import BaseRepository from '../database/BaseRepository.js';
import { toCamel, toDateOnly, inClob, parseJsonColumn } from '../database/mapper.js';

function toApproval(row) {
  const r = toCamel(row);
  return {
    approvalsId: r.approvalsId,
    applicationsId: r.applicationsId,
    reviewerId: r.reviewerId,
    reviewerName: r.reviewerName ?? null,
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
    await this.#db.write(
      `INSERT INTO gry_approvals
         (applications_id, reviewer_id, action, notes, approved_amount,
          approved_installment, suggestions_json, requested_docs_json, due_date)
       VALUES (:applicationsId, :reviewerId, :action, :notes, :approvedAmount,
               :approvedInstallment, :suggestionsJson, :requestedDocsJson,
               TO_DATE(:dueDate, 'YYYY-MM-DD'))`,
      {
        applicationsId: data.applicationsId,
        reviewerId: data.reviewerId,
        action: data.action,
        notes: data.notes ?? null,
        approvedAmount: data.approvedAmount ?? null,
        approvedInstallment: data.approvedInstallment ?? null,
        suggestionsJson: inClob(data.suggestions ? JSON.stringify(data.suggestions) : null),
        requestedDocsJson: inClob(data.requestedDocs ? JSON.stringify(data.requestedDocs) : null),
        dueDate: data.dueDate ?? null,
      },
      tx
    );
  }

  async listByApplication(applicationsId) {
    const result = await this.#db.read(
      `SELECT v.approvals_id, v.applications_id, v.reviewer_id, v.action, v.notes,
              v.approved_amount, v.approved_installment, v.suggestions_json,
              v.requested_docs_json, v.due_date, v.created_at,
              u.name AS reviewer_name
         FROM gry_approvals v
         JOIN gry_app_users u ON u.app_users_id = v.reviewer_id
        WHERE v.applications_id = :applicationsId
        ORDER BY v.created_at ASC, v.approvals_id ASC`,
      { applicationsId }
    );
    return BaseRepository.all(result, toApproval);
  }

  /** Keputusan terakhir, atau null. */
  async findLatestByApplication(applicationsId) {
    const items = await this.listByApplication(applicationsId);
    return items.at(-1) ?? null;
  }
}

export default ApprovalRepository;
