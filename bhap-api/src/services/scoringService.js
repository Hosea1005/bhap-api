import {
  NotFoundError,
  DocumentsIncompleteError,
  InvalidStateTransitionError,
  AiUnavailableError,
  ValidationError,
  BusinessRuleError,
} from '../errors/index.js';
import { APPLICATION_STATUS, DOKUMEN_WAJIB, APPROVAL_ACTION } from '../constants.js';
import { recordCreditScore } from './shared/recordCreditScore.js';
import { staticParameters } from './simulationParameterService.js';
import { scoreView, nasabahScoreView } from './shared/views.js';
import { preliminaryReviewOf } from './shared/preliminaryReviewOf.js';
import { predictApproval } from '../rules/approvalPrediction.js';
import * as statusMachine from '../rules/statusMachine.js';
import { rejectionSuggestions } from '../rules/rejectionSuggestions.js';
import logger from '../utils/logger.js';

const SCORABLE_STATUSES = Object.freeze([
  APPLICATION_STATUS.CREDIT_SCORING,
  APPLICATION_STATUS.UNDER_REVIEW,
]);

class ScoringService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   documents: import('../repositories/documentRepository.js').default,
   *   scores: import('../repositories/scoreRepository.js').default,
   *   statusHistory: import('../repositories/statusHistoryRepository.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default,
   *   parameters?: {get: () => Promise<object>},
   *   dsrLimitPercent?: number,
   *   ruleVersion: string,
   *   creditInsightService: import('../integrations/ai/CreditInsightService.js').default | null
   * }} deps
   */
  constructor({
    applications,
    documents,
    scores,
    statusHistory,
    unitOfWork,
    parameters,
    dsrLimitPercent,
    ruleVersion,
    creditInsightService,
  }) {
    this.applications = applications;
    this.documents = documents;
    this.scores = scores;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
    this.parameters = parameters ?? staticParameters(dsrLimitPercent ? { dsrLimitPercent } : {});
    this.ruleVersion = ruleVersion;
    this.creditInsightService = creditInsightService;
  }

  async runCreditScoring({ actor, applicationsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    // Pengajuan cabang lain: 404 (35 §6).
    application.assertVisibleTo(actor);

    // Skor adalah dasar keputusan. Menambah skor sesudah keputusan membuat
    // skor "terbaru" berbeda dari yang dilihat pemutus. isDecided, bukan
    // isFinal: APPROVED tidak lagi final, tetapi sudah diputus.
    if (application.isDecided()) {
      throw new InvalidStateTransitionError(application.status, APPLICATION_STATUS.UNDER_REVIEW);
    }

    // Tanpa penjagaan ini, skor bisa dihitung atas penghasilan yang belum
    // diverifikasi siapa pun.
    const verified = await this.documents.verifiedTypes(applicationsId);
    const required = DOKUMEN_WAJIB[application.employmentStatus] ?? [];
    const missing = required.filter((type) => !verified.includes(type));
    if (missing.length > 0) {
      throw new DocumentsIncompleteError(missing);
    }

    // UNDER_REVIEW diizinkan untuk hitung ulang sebelum keputusan.
    if (!SCORABLE_STATUSES.includes(application.status)) {
      throw new InvalidStateTransitionError(application.status, APPLICATION_STATUS.UNDER_REVIEW);
    }

    const { dsrLimitPercent } = await this.parameters.get();
    const score = await this.unitOfWork.run((tx) =>
      recordCreditScore(
        { application, actorId: actor.appUsersId, actorRole: actor.role, tx },
        { ...this, dsrLimitPercent }
      )
    );
    return scoreView(score);
  }

  async getLatestScore({ actor, applicationsId }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    const score = await this.scores.findLatestByApplication(applicationsId);
    if (!score) throw new NotFoundError('Pengajuan ini belum punya skor.');
    // Nasabah hanya melihat tier risiko dan DSR-nya.
    return actor.isOfficer?.() ? scoreView(score) : nasabahScoreView(score);
  }

  /**
 * Menerjemahkan skor kredit terakhir (yang SUDAH dihitung deterministik oleh
 * creditScoring.js lewat RunCreditScoring) jadi narasi bahasa natural untuk
 * staf. Tidak pernah menghitung ulang skor, tidak pernah menulis apa pun ke
 * database -- murni membaca skor terakhir dan merangkainya jadi kalimat.
 *
 * Kalau AI tidak tersedia, staf tetap bisa membaca breakdown mentah lewat
 * GET /applications/:id/score seperti biasa; endpoint ini sekadar kemudahan
 * membaca, bukan jalur wajib dalam alur keputusan.
 */
  async explainCreditScore({ actor, applicationsId }) {
    if (!this.creditInsightService) {
      throw new AiUnavailableError();
    }

    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    const score = await this.scores.findLatestByApplication(applicationsId);
    if (!score) throw new NotFoundError('Pengajuan ini belum punya skor.');

    const { narrative } = await this.creditInsightService.explainScore({ application, score });

    return {
      applicationsId: application.applicationsId,
      score: score.score,
      riskTier: score.riskTier,
      narrative,
    };
  }

  /**
 * Menyusun draft teks untuk field `notes` di POST /applications/:id/decision,
 * berdasar skor yang sudah ada. Paling berguna untuk kasus APPROVE pada
 * risiko HIGH, yang menurut DecideApplication memang MEWAJIBKAN catatan
 * justifikasi -- staf tinggal baca, edit seperlunya, lalu kirim sendiri lewat
 * endpoint decide yang sudah ada.
 *
 * Service ini TIDAK PERNAH memanggil decideApplication dan tidak menulis
 * apa pun ke database -- murni membaca skor terakhir dan menyusun teks draft.
 */
  async draftDecisionNotes({ actor, applicationsId, action }) {
    if (!this.creditInsightService) {
      throw new AiUnavailableError();
    }

    if (!Object.values(APPROVAL_ACTION).includes(action)) {
      throw new ValidationError('Aksi tidak dikenal.', [{ field: 'action', issue: 'invalid' }]);
    }

    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    const score = await this.scores.findLatestByApplication(applicationsId);
    if (!score) throw new NotFoundError('Pengajuan ini belum punya skor.');

    const { draftNotes } = await this.creditInsightService.draftDecisionNotes({
      application,
      score,
      action,
    });

    return { applicationsId: application.applicationsId, action, draftNotes };
  }

  /**
   * GET /applications/:id/prediction. Ringkasan dan prediksi peluang
   * disetujui untuk nasabah setelah form dikirim (rules/approvalPrediction.js).
   *
   * Dasarnya skor resmi bila sudah ada, selain itu perkiraan dari data form.
   * Tidak menulis apa pun. STAFF/ADMIN juga menerima angka skor (perkiraan dan
   * resmi); nasabah hanya tier, DSR, dan penjelasan.
   *
   * narrative=true menambah ringkasan bahasa natural dari AI. Gagal atau AI
   * tidak tersedia -> narrative null; prediksinya tetap dikirim.
   */
  async predictApplication({ actor, applicationsId, narrative = false }) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    const staffView = Boolean(actor.isOfficer?.());
    // Nasabah tidak melihat PENDING_APPROVAL (35 §5).
    const status = staffView ? application.status : statusMachine.statusForApplicant(application.status);
    const [params, officialScore, stats] = await Promise.all([
      this.parameters.get(),
      this.scores.findLatestByApplication(applicationsId),
      this.scores.decisionStatsByTier(),
    ]);

    const review = preliminaryReviewOf(application, {
      params,
      ruleVersion: this.ruleVersion,
      includeScore: staffView,
    });
    if (!review) {
      throw new BusinessRuleError('Data pengajuan ini belum lengkap untuk diprediksi.', {
        applicationsId: application.applicationsId,
      });
    }

    const riskTier = officialScore?.riskTier ?? review.estimatedRiskTier;
    const prediction = predictApproval({
      status,
      review,
      officialScore,
      tierStats: stats[riskTier] ?? null,
      improvementTips: rejectionSuggestions({
        application,
        dsrLimitPercent: Number(params.dsrLimitPercent),
        dpMaxPercent: Number(params.dpMaxPercent),
      }),
    });

    let text = null;
    if (narrative && this.creditInsightService) {
      try {
        ({ narrative: text } = await this.creditInsightService.summarizeForApplicant({ review, prediction }));
      } catch (error) {
        logger.warn({ err: error, applicationsId: application.applicationsId }, 'prediction_narrative_failed');
      }
    }

    return {
      applicationsId: application.applicationsId,
      applicationNumber: application.applicationNumber,
      status,
      prediction,
      review,
      officialScore: staffView ? scoreView(officialScore) : nasabahScoreView(officialScore),
      narrative: text,
    };
  }
}

export default ScoringService;
