import { APPLICATION_STATUS as S, APPROVAL_ACTION, PROPERTY_STATUS, ROLES } from '../constants.js';
import * as statusMachine from './statusMachine.js';

/**
 * Aturan penyaringan data pengajuan per pembaca (dokumen 35 §4-§5). Fungsi
 * murni; penyaringan WAJIB di server, menyembunyikan di layar tidak cukup.
 */

/**
 * Filter status I2 untuk nasabah: UNDER_REVIEW mencakup PENDING_APPROVAL, dan
 * PENDING_APPROVAL sendiri tidak pernah cocok (nasabah tidak mengenal status itu).
 * @param {string[]|undefined} statuses
 * @returns {string[]|undefined} undefined = tanpa filter; [] = pasti kosong
 */
function applicantStatusFilter(statuses) {
  if (!statuses?.length) return statuses;
  const result = statuses.filter((status) => status !== S.PENDING_APPROVAL);
  if (result.includes(S.UNDER_REVIEW)) result.push(S.PENDING_APPROVAL);
  return result;
}

/**
 * Timeline M1 untuk nasabah:
 *   1. baris aktivitas (event terisi) dibuang;
 *   2. perpindahan KE PENDING_APPROVAL dan PENDING_APPROVAL -> UNDER_REVIEW dibuang;
 *   3. fromStatus PENDING_APPROVAL ditulis UNDER_REVIEW;
 *   4. catatan perpindahan ke APPROVED dikosongkan (catatan pemutus internal).
 */
function applicantTimeline(rows) {
  return rows
    .filter((row) => !row.event)
    .filter((row) => row.toStatus !== S.PENDING_APPROVAL)
    .filter((row) => !(row.fromStatus === S.PENDING_APPROVAL && row.toStatus === S.UNDER_REVIEW))
    .map((row) => ({
      ...row,
      fromStatus: statusMachine.statusForApplicant(row.fromStatus),
      notes: row.toStatus === S.APPROVED ? null : row.notes,
    }));
}

const isRecommendation = (row) => row.actorRole === ROLES.STAFF && row.action === APPROVAL_ACTION.APPROVE;

/**
 * Baris keputusan akhir untuk status sekarang, atau null:
 *   - disetujui: APPROVE terakhir dari pemutus, atau dari analis yang
 *     berplafon (alur lama, sebelum ada pemutus);
 *   - ditolak: REJECT terakhir (analis atau pemutus).
 * @param {object[]} approvals urut waktu naik
 */
function finalDecisionOf(status, approvals) {
  const rows = [...approvals].reverse();
  if (statusMachine.isApproved(status)) {
    return (
      rows.find((row) => row.action === APPROVAL_ACTION.APPROVE &&
        (row.actorRole === ROLES.APPROVER || row.approvedAmount !== null)) ??
      rows.find((row) => row.action === APPROVAL_ACTION.APPROVE) ??
      null
    );
  }
  if (status === S.REJECTED) return rows.find((row) => row.action === APPROVAL_ACTION.REJECT) ?? null;
  return null;
}

/**
 * `decision` di I3, sama untuk semua role (35 §4, §5):
 *   - disetujui: plafon dan cicilan, tanpa catatan analis maupun pemutus;
 *   - ditolak: alasan dan saran (memang untuk nasabah);
 *   - DOCUMENT_REVISION: permintaan perbaikan terakhir dari analis;
 *   - status lain (termasuk PENDING_APPROVAL dan UNDER_REVIEW setelah
 *     dikembalikan pemutus): null.
 */
function decisionFor(application, approvals) {
  const { status } = application;
  const latest = approvals.at(-1) ?? null;

  if (statusMachine.isApproved(status)) {
    const row = finalDecisionOf(status, approvals);
    return {
      action: APPROVAL_ACTION.APPROVE,
      officerNote: null,
      approvedAmount: row?.approvedAmount ?? Number(application.loanAmount),
      monthlyInstallment: row?.approvedInstallment ?? Number(application.monthlyInstallment),
      suggestions: [],
      requestedDocs: [],
      dueDate: null,
      decidedAt: application.decidedAt ?? row?.createdAt ?? null,
      decidedByName: row?.reviewerName ?? null,
    };
  }
  if (status === S.REJECTED) {
    const row = finalDecisionOf(status, approvals);
    return row ? decisionRowView(row) : null;
  }
  if (status === S.DOCUMENT_REVISION && latest?.actorRole === ROLES.STAFF &&
      latest.action === APPROVAL_ACTION.REQUEST_REVISION) {
    return decisionRowView(latest);
  }
  return null;
}

function decisionRowView(row) {
  return {
    action: row.action,
    officerNote: row.notes,
    approvedAmount: null,
    monthlyInstallment: null,
    suggestions: row.suggestions ?? [],
    requestedDocs: row.requestedDocs ?? [],
    dueDate: row.dueDate,
    decidedAt: row.createdAt,
    decidedByName: row.reviewerName,
  };
}

/**
 * Objek `internal` I3, hanya untuk petugas (35 §4).
 * @param {object[]} approvals urut waktu naik
 * @param {object[]} history   timeline lengkap, urut waktu naik
 */
function internalView(application, approvals, history, { propertyUnavailable }) {
  const rows = [...approvals].reverse();
  const recommendation = rows.find(isRecommendation) ?? null;
  const approverNote = rows.find((row) => row.actorRole === ROLES.APPROVER && row.notes) ?? null;
  const decided = statusMachine.isDecided(application.status) ? finalDecisionOf(application.status, approvals) : null;
  const submittedForApproval = [...history].reverse().find((row) => !row.event && row.toStatus === S.PENDING_APPROVAL);

  return {
    recommendation: recommendation
      ? { text: recommendation.notes, at: recommendation.createdAt, byName: recommendation.reviewerName }
      : null,
    approverNote: approverNote
      ? { text: approverNote.notes, at: approverNote.createdAt, byName: approverNote.reviewerName, action: approverNote.action }
      : null,
    approverRevisionCount: Number(application.approverRevisionCount ?? 0),
    submittedForApprovalAt: submittedForApproval?.changedAt ?? null,
    decidedBy: decided
      ? { name: decided.reviewerName, role: decided.actorRole, at: application.decidedAt ?? decided.createdAt }
      : null,
    propertyUnavailable,
  };
}

/**
 * Rumah tidak lagi tersedia untuk pengajuan ini (35 §4):
 *   - sudah disetujui: properti INACTIVE, atau SOLD padahal jumlah pengajuan
 *     disetujui tidak sama dengan unit_quota (terjual lewat jalur lain);
 *   - belum diputus: INACTIVE, SOLD, atau kuota habis;
 *   - ditolak: tidak relevan, false.
 * @param {{status: string, unitQuota: number|null, unitsRemaining: number|null}|null} property
 */
function isPropertyUnavailable(applicationStatus, property) {
  if (!property || applicationStatus === S.REJECTED) return false;
  if (property.status === PROPERTY_STATUS.INACTIVE) return true;
  const quota = property.unitQuota ?? null;
  if (statusMachine.isApproved(applicationStatus)) {
    if (property.status !== PROPERTY_STATUS.SOLD) return false;
    const approvedCount = quota === null ? null : quota - Number(property.unitsRemaining ?? 0);
    return approvedCount !== quota || quota === null;
  }
  if (property.status === PROPERTY_STATUS.SOLD) return true;
  return quota !== null && Number(property.unitsRemaining) === 0;
}

export {
  applicantStatusFilter,
  applicantTimeline,
  finalDecisionOf,
  decisionFor,
  internalView,
  isPropertyUnavailable,
};
