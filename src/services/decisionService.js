import * as statusMachine from '../rules/statusMachine.js';
import {
  NotFoundError,
  InvalidStateTransitionError,
  ValidationError,
} from '../errors/index.js';
import { APPROVAL_ACTION, RISK_TIER } from '../constants.js';

class DecisionService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   approvals: import('../repositories/approvalRepository.js').default,
   *   documents: import('../repositories/documentRepository.js').default,
   *   scores: import('../repositories/scoreRepository.js').default,
   *   statusHistory: import('../repositories/statusHistoryRepository.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default
   * }} deps
   */
  constructor({ applications, approvals, documents, scores, statusHistory, unitOfWork }) {
    this.applications = applications;
    this.approvals = approvals;
    this.documents = documents;
    this.scores = scores;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
  }

  /**
 * Satu request, tiga tabel: gry_applications, gry_approvals, gry_status_history.
 *
 * Urutannya mengikuti 06-transaksi.sql Skenario A dan tidak boleh ditukar:
 * UPDATE bersyarat lebih dulu, periksa jumlah baris, baru INSERT. Kalau
 * UPDATE menghasilkan nol baris dan prosesnya tetap dilanjutkan, satu
 * pengajuan bisa punya dua baris keputusan dan dua riwayat -- data rusak tanpa
 * satu pun pesan error.
 */
  async decideApplication({ actor, applicationsId, action, notes }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');

    const to = statusMachine.statusForAction(action);
    statusMachine.assertTransition(application.status, to);

    if (action === APPROVAL_ACTION.APPROVE && !notes?.trim()) {
      const latest = await this.scores.findLatestByApplication(applicationsId);
      if (latest?.riskTier === RISK_TIER.HIGH) {
        throw new ValidationError(
          'Menyetujui pengajuan berisiko HIGH wajib disertai catatan justifikasi.',
          [{ field: 'notes', issue: 'required' }]
        );
      }
    }

    const setDecidedAt = statusMachine.requiresDecidedAt(to);
    const from = application.status;

    return this.unitOfWork.run(async (tx) => {
      const moved = await this.applications.transitionStatus(
        applicationsId,
        from,
        to,
        setDecidedAt,
        tx
      );

      // Nol baris berarti ada staf lain yang mendahului. Melempar di sini
      // membatalkan seluruh transaksi lewat UnitOfWork -- tidak ada baris
      // keputusan maupun riwayat yang tertinggal.
      if (moved === 0) {
        throw new InvalidStateTransitionError(from, to);
      }

      // Tanpa pengulangan verifikasi, ketiga dokumen tetap VERIFIED dan tidak
      // ada aksi yang memajukan pengajuan lagi: statusnya tersangkut.
      if (action === APPROVAL_ACTION.REQUEST_REVISION) {
        await this.documents.resetVerification(applicationsId, tx);
      }

      await this.approvals.create(
        { applicationsId, reviewerId: actor.appUsersId, action, notes },
        tx
      );

      await this.statusHistory.create(
        {
          applicationsId,
          fromStatus: from,
          toStatus: to,
          changedBy: actor.appUsersId,
          notes,
        },
        tx
      );

      // tx diteruskan: tanpa itu pembacaan memakai koneksi lain dan
      // mengembalikan status lama, karena transaksi ini belum di-commit.
      return this.applications.findById(applicationsId, tx);
    });
  }
}

export default DecisionService;
