import * as statusMachine from '../rules/statusMachine.js';
import { rejectionSuggestions } from '../rules/rejectionSuggestions.js';
import {
  NotFoundError,
  InvalidStateTransitionError,
  ValidationError,
  UnitQuotaExhaustedError,
  SameReviewerError,
} from '../errors/index.js';
import {
  APPROVAL_ACTION,
  RISK_TIER,
  ACTOR_ROLE,
  ROLES,
  REVISION_DUE_DAYS,
  PROPERTY_STATUS,
  AUDIT_ENTITY,
} from '../constants.js';
import { staticParameters } from './simulationParameterService.js';
import { wibDatePlusDays } from './shared/views.js';
import { auditChanges } from './shared/audit.js';

const NOTE_MIN = 5;

/**
 * Keputusan pengajuan, dua langkah oleh dua orang (dokumen 35 §2):
 *
 *   L1 (STAFF, analis)    UNDER_REVIEW -> PENDING_APPROVAL (rekomendasi) | DOCUMENT_REVISION | REJECTED
 *   L3 (APPROVER, pemutus) PENDING_APPROVAL -> APPROVED | UNDER_REVIEW (kembali ke analis) | REJECTED
 *
 * Satu request, beberapa tabel: gry_applications, gry_approvals,
 * gry_revision_requests, gry_status_history (+ outbox, notifikasi).
 *
 * Urutannya mengikuti 06-transaksi.sql Skenario A dan tidak boleh ditukar:
 * UPDATE bersyarat lebih dulu, periksa jumlah baris, baru INSERT. Kalau
 * UPDATE menghasilkan nol baris dan prosesnya tetap dilanjutkan, satu
 * pengajuan bisa punya dua keputusan -- data rusak tanpa satu pun pesan error.
 */
class DecisionService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   approvals: import('../repositories/approvalRepository.js').default,
   *   scores: import('../repositories/scoreRepository.js').default,
   *   statusHistory: import('../repositories/statusHistoryRepository.js').default,
   *   revisionRequests?: import('../repositories/revisionRequestRepository.js').default,
   *   properties?: import('../repositories/propertyRepository.js').default,
   *   auditLogs?: import('../repositories/auditLogRepository.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default,
   *   parameters?: {get: () => Promise<object>},
   *   now?: () => number
   * }} deps
   */
  constructor({
    applications,
    approvals,
    scores,
    statusHistory,
    revisionRequests,
    properties,
    auditLogs,
    unitOfWork,
    parameters,
    now = Date.now,
  }) {
    this.properties = properties;
    this.applications = applications;
    this.approvals = approvals;
    this.scores = scores;
    this.statusHistory = statusHistory;
    this.revisionRequests = revisionRequests;
    this.auditLogs = auditLogs;
    this.unitOfWork = unitOfWork;
    this.parameters = parameters ?? staticParameters();
    this.now = now;
  }

  /**
   * L1, analis. APPROVE tidak lagi menyetujui: pengajuan dikirim ke pemutus
   * (PENDING_APPROVAL, decided_at tetap null) dengan catatan rekomendasi yang
   * selalu wajib. Plafon tidak lagi diterima (K2) dan kuota unit diperiksa
   * di L3. REQUEST_REVISION dan REJECT tidak berubah.
   */
  async decideApplication({ actor, applicationsId, action, notes, requestedDocs, dueDate, suggestions }) {
    const application = await this.#loadVisible(actor, applicationsId);

    const to = statusMachine.statusForAction(action, ROLES.STAFF);
    // APPROVE/REQUEST_REVISION hanya saat UNDER_REVIEW; REJECT juga boleh dari
    // SUBMITTED, DOCUMENT_VERIFICATION, DOCUMENT_REVISION (statusMachine.DECISION_SOURCES).
    if (!statusMachine.canDecide(application.status, action, ROLES.STAFF)) {
      throw new InvalidStateTransitionError(application.status, to);
    }
    statusMachine.assertTransition(application.status, to);

    const note = notes?.trim() || null;
    // Validator sudah mewajibkan catatan; penjagaan kedua untuk pemanggil lain.
    if (action === APPROVAL_ACTION.APPROVE && (note ?? '').length < NOTE_MIN) {
      throw notesRequired('Tulis catatan rekomendasi untuk pemutus, minimal 5 karakter.');
    }

    const today = wibDatePlusDays(0, new Date(this.now()));
    // Rekomendasi analis tidak berplafon: plafon ditetapkan saat pemutus
    // menyetujui (approved_amount = loan_amount).
    const record = { applicationsId, reviewerId: actor.appUsersId, action, notes: note, actorRole: ROLES.STAFF };
    let revisionDueDate = null;

    if (action === APPROVAL_ACTION.REJECT) {
      record.suggestions = await this.#suggestionsFor(application, suggestions);
    }

    if (action === APPROVAL_ACTION.REQUEST_REVISION) {
      revisionDueDate = dueDate ?? wibDatePlusDays(REVISION_DUE_DAYS, new Date(this.now()));
      if (revisionDueDate < today) {
        throw new ValidationError('Tenggat tidak boleh sebelum hari ini.', [
          { field: 'dueDate', issue: 'too_small', message: 'Tenggat tidak boleh sebelum hari ini.' },
        ]);
      }
      record.requestedDocs = requestedDocs;
      record.dueDate = revisionDueDate;
    }

    const from = application.status;
    return this.unitOfWork.run(async (tx) => {
      const moved = await this.applications.transitionStatus(
        applicationsId,
        from,
        to,
        statusMachine.decidedAtChange(from, to),
        tx,
        { revisionDueDate }
      );
      // Nol baris: staf lain mendahului. Melempar membatalkan seluruh transaksi.
      if (moved === 0) throw new InvalidStateTransitionError(from, to);

      await this.approvals.create(record, tx);
      if (action === APPROVAL_ACTION.REQUEST_REVISION) {
        await this.revisionRequests?.createMany(applicationsId, requestedDocs, actor.appUsersId, tx);
      }
      if (action === APPROVAL_ACTION.REJECT) {
        // Ditolak dari DOCUMENT_REVISION: permintaan revisi yang masih terbuka ditutup.
        await this.revisionRequests?.resolveAll(applicationsId, tx);
      }
      // Masuk PENDING_APPROVAL tidak memberi tahu nasabah (statusHistory).
      await this.statusHistory.create(
        {
          applicationsId,
          fromStatus: from,
          toStatus: to,
          changedBy: actor.appUsersId,
          actorRole: ACTOR_ROLE.STAFF,
          notes: note,
        },
        tx
      );

      return this.#result(applicationsId, to, tx);
    });
  }

  /**
   * L3, pemutus. Urutan cek: pengajuan ada dan terlihat (404), status
   * PENDING_APPROVAL (409), bukan orang yang sama dengan analis pemberi
   * rekomendasi terakhir (403 SAME_REVIEWER), catatan risiko tinggi (400),
   * lalu kuota unit di dalam transaksi (422).
   *
   *   APPROVE           -> APPROVED, decided_at diisi; plafon = pinjaman yang
   *                        diajukan (pemutus tidak bisa mengubahnya); properti
   *                        menjadi SOLD bila ini unit terakhir.
   *   REQUEST_REVISION  -> UNDER_REVIEW (kembali ke analis), approver_revision_count + 1.
   *                        Nasabah tidak diberi tahu.
   *   REJECT            -> REJECTED, decided_at diisi; saran untuk nasabah.
   */
  async decideAsApprover({ actor, applicationsId, action, notes }) {
    const application = await this.#loadVisible(actor, applicationsId);

    const to = statusMachine.statusForAction(action, ROLES.APPROVER);
    if (!statusMachine.canDecide(application.status, action, ROLES.APPROVER)) {
      throw new InvalidStateTransitionError(
        application.status,
        to,
        'Pengajuan ini tidak sedang menunggu keputusan pemutus.'
      );
    }
    statusMachine.assertTransition(application.status, to);

    const recommendation = await this.approvals.findLatestRecommendation(applicationsId);
    if (recommendation && Number(recommendation.reviewerId) === Number(actor.appUsersId)) {
      throw new SameReviewerError();
    }

    const note = notes?.trim() || null;
    if (action === APPROVAL_ACTION.APPROVE && (note ?? '').length < NOTE_MIN) {
      const latest = await this.scores.findLatestByApplication(applicationsId);
      if (latest?.riskTier === RISK_TIER.HIGH) {
        throw notesRequired('Menyetujui pengajuan berisiko tinggi wajib disertai catatan, minimal 5 karakter.');
      }
    }

    const record = { applicationsId, reviewerId: actor.appUsersId, action, notes: note, actorRole: ROLES.APPROVER };
    if (action === APPROVAL_ACTION.APPROVE) {
      record.approvedAmount = Number(application.loanAmount);
      record.approvedInstallment = Number(application.monthlyInstallment);
    }
    if (action === APPROVAL_ACTION.REJECT) {
      record.suggestions = await this.#suggestionsFor(application);
    }

    const from = application.status;
    return this.unitOfWork.run(async (tx) => {
      const quota = action === APPROVAL_ACTION.APPROVE
        ? await this.#assertUnitAvailable(application.propertiesId, tx)
        : null;

      const moved = await this.applications.transitionStatus(
        applicationsId,
        from,
        to,
        statusMachine.decidedAtChange(from, to),
        tx,
        { incrementApproverRevision: action === APPROVAL_ACTION.REQUEST_REVISION }
      );
      // Nol baris: pemutus lain lebih dulu.
      if (moved === 0) {
        throw new InvalidStateTransitionError(from, to, 'Pengajuan ini sudah diputus pemutus lain. Muat ulang halaman.');
      }

      // Keputusan 35 §13 no. 3: unit terakhir -> properti SOLD di transaksi yang sama.
      if (quota && quota.unitsRemaining === 1 && quota.status !== PROPERTY_STATUS.SOLD) {
        await this.properties.setStatus(application.propertiesId, PROPERTY_STATUS.SOLD, tx);
        await auditChanges(this.auditLogs, {
          entityType: AUDIT_ENTITY.PROPERTY,
          entityId: Number(application.propertiesId),
          before: { status: quota.status },
          after: { status: PROPERTY_STATUS.SOLD },
          fields: ['status'],
          actor,
          reason: `Unit terakhir disetujui (${application.applicationNumber ?? applicationsId}).`,
          tx,
        });
      }

      await this.approvals.create(record, tx);
      // PENDING_APPROVAL -> UNDER_REVIEW tidak memberi tahu nasabah (statusHistory).
      await this.statusHistory.create(
        {
          applicationsId,
          fromStatus: from,
          toStatus: to,
          changedBy: actor.appUsersId,
          actorRole: ACTOR_ROLE.APPROVER,
          notes: note,
        },
        tx
      );

      return this.#result(applicationsId, to, tx);
    });
  }

  /** 404 bila tidak ada atau di luar cabang petugas (35 §6). */
  async #loadVisible(actor, applicationsId) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);
    return application;
  }

  async #suggestionsFor(application, provided) {
    if (provided?.length) return provided;
    const params = await this.parameters.get();
    return rejectionSuggestions({
      application,
      dsrLimitPercent: params.dsrLimitPercent,
      dpMaxPercent: params.dpMaxPercent,
    });
  }

  async #result(applicationsId, to, tx) {
    // tx diteruskan: tanpa itu pembacaan memakai koneksi lain dan
    // mengembalikan status lama.
    const updated = await this.applications.findById(applicationsId, tx);
    return {
      applicationsId: updated?.applicationsId ?? applicationsId,
      status: updated?.status ?? to,
      decidedAt: updated?.decidedAt ?? null,
    };
  }

  /**
   * A1: properti berkuota harus masih punya unit. Baris properti dikunci
   * (FOR UPDATE) sampai transaksi selesai, jadi dua approve untuk unit
   * terakhir tidak bisa sama-sama lolos.
   * @returns {Promise<{status?: string, unitQuota: number|null, unitsRemaining: number|null}|null>}
   */
  async #assertUnitAvailable(propertiesId, tx) {
    if (!this.properties) return null;
    const quota = await this.properties.lockQuota(propertiesId, tx);
    if (quota && quota.unitsRemaining === 0) {
      throw new UnitQuotaExhaustedError({
        propertiesId: Number(propertiesId),
        unitQuota: quota.unitQuota,
        unitsRemaining: 0,
      });
    }
    return quota;
  }
}

function notesRequired(message) {
  return new ValidationError(message, [{ field: 'notes', issue: 'required', message }]);
}

export default DecisionService;
