import * as statusMachine from '../rules/statusMachine.js';
import * as annuity from '../rules/annuity.js';
import { rejectionSuggestions } from '../rules/rejectionSuggestions.js';
import {
  NotFoundError,
  InvalidStateTransitionError,
  ValidationError,
  BusinessRuleError,
  UnitQuotaExhaustedError,
} from '../errors/index.js';
import {
  APPROVAL_ACTION,
  RISK_TIER,
  ACTOR_ROLE,
  REVISION_DUE_DAYS,
} from '../constants.js';
import { staticParameters } from './simulationParameterService.js';
import { wibDatePlusDays } from './shared/views.js';

/**
 * L1. Satu request, beberapa tabel: gry_applications, gry_approvals,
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
    this.unitOfWork = unitOfWork;
    this.parameters = parameters ?? staticParameters();
    this.now = now;
  }

  async decideApplication({ actor, applicationsId, action, notes, requestedDocs, dueDate, approvedAmount, suggestions }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');

    const to = statusMachine.statusForAction(action);
    // APPROVE/REQUEST_REVISION hanya saat UNDER_REVIEW; REJECT juga boleh dari
    // SUBMITTED, DOCUMENT_VERIFICATION, DOCUMENT_REVISION (statusMachine.DECISION_SOURCES).
    if (!statusMachine.canDecide(application.status, action)) {
      throw new InvalidStateTransitionError(application.status, to);
    }
    statusMachine.assertTransition(application.status, to);

    const note = notes?.trim() || null;
    if (action === APPROVAL_ACTION.APPROVE && !note) {
      const latest = await this.scores.findLatestByApplication(applicationsId);
      if (latest?.riskTier === RISK_TIER.HIGH) {
        throw new ValidationError('Menyetujui pengajuan berisiko tinggi wajib disertai catatan.', [
          { field: 'notes', issue: 'required', message: 'Catatan wajib diisi untuk risiko tinggi.' },
        ]);
      }
    }

    const today = wibDatePlusDays(0, new Date(this.now()));
    const record = { applicationsId, reviewerId: actor.appUsersId, action, notes: note };
    let revisionDueDate = null;

    if (action === APPROVAL_ACTION.APPROVE) {
      const loanAmount = Number(application.loanAmount);
      const amount = approvedAmount ?? loanAmount;
      if (amount > loanAmount) {
        throw new BusinessRuleError('Plafon disetujui tidak boleh melebihi pinjaman yang diajukan.', {
          field: 'approvedAmount',
        });
      }
      record.approvedAmount = amount;
      record.approvedInstallment =
        amount === loanAmount
          ? Number(application.monthlyInstallment)
          : annuity.monthlyInstallment({
              principal: amount,
              annualRatePercent: Number(application.interestRateSnapshot),
              tenorMonths: Number(application.tenorMonths),
            });
    }

    if (action === APPROVAL_ACTION.REJECT) {
      const params = await this.parameters.get();
      record.suggestions = suggestions?.length
        ? suggestions
        : rejectionSuggestions({
            application,
            dsrLimitPercent: params.dsrLimitPercent,
            dpMaxPercent: params.dpMaxPercent,
          });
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
      if (action === APPROVAL_ACTION.APPROVE) await this.#assertUnitAvailable(application.propertiesId, tx);

      const moved = await this.applications.transitionStatus(
        applicationsId,
        from,
        to,
        statusMachine.requiresDecidedAt(to),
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

      // tx diteruskan: tanpa itu pembacaan memakai koneksi lain dan
      // mengembalikan status lama.
      const updated = await this.applications.findById(applicationsId, tx);
      return {
        applicationsId: updated?.applicationsId ?? applicationsId,
        status: updated?.status ?? to,
        decidedAt: updated?.decidedAt ?? null,
      };
    });
  }

  /**
   * A1: properti berkuota harus masih punya unit. Baris properti dikunci
   * (FOR UPDATE) sampai transaksi selesai, jadi dua approve untuk unit
   * terakhir tidak bisa sama-sama lolos.
   */
  async #assertUnitAvailable(propertiesId, tx) {
    if (!this.properties) return;
    const quota = await this.properties.lockQuota(propertiesId, tx);
    if (quota && quota.unitsRemaining === 0) {
      throw new UnitQuotaExhaustedError({
        propertiesId: Number(propertiesId),
        unitQuota: quota.unitQuota,
        unitsRemaining: 0,
      });
    }
  }
}

export default DecisionService;
