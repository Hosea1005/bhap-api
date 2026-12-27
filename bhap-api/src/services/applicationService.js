import * as annuity from '../rules/annuity.js';
import * as statusMachine from '../rules/statusMachine.js';
import {
  applicantStatusFilter,
  applicantTimeline,
  decisionFor,
  internalView,
  isPropertyUnavailable,
} from '../rules/applicantView.js';
import Application from '../models/Application.js';
import {
  NotFoundError,
  BusinessRuleError,
  ConsentRequiredError,
  ActiveApplicationExistsError,
  InvalidStateTransitionError,
  UnitQuotaExhaustedError,
  ConfirmationRequiredError,
  ConfirmationNotApprovedError,
} from '../errors/index.js';
import crypto from 'node:crypto';
import {
  PROPERTY_STATUS,
  APPLICATION_STATUS,
  REUSABLE_DOCUMENT_TYPES,
  TIMELINE_EVENT,
  ACTOR_ROLE,
  CONFIRMATION_CHANNEL,
  CONFIRMATION_STATUS,
  CONFIRMATION_TTL_SECONDS,
  CONFIRMATION_USE_WINDOW_SECONDS,
} from '../constants.js';
import { loadActiveRate } from './shared/loadActiveRate.js';
import { preliminaryReviewOf } from './shared/preliminaryReviewOf.js';
import { staticParameters } from './simulationParameterService.js';
import { documentView, documentsView, nasabahScoreView, scoreView, maskNik } from './shared/views.js';
import logger from '../utils/logger.js';

const RELATED_SIMULATION_LIMIT = 10;

/**
 * Pengajuan KPR: dibuat (I1), dicari (I2), dibaca (I3), dikonfirmasi di
 * wondr (I4/I5), dan ditelusuri (M1).
 */
class ApplicationService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   properties: import('../repositories/propertyRepository.js').default,
   *   rates: import('../repositories/rateRepository.js').default,
   *   branches?: import('../repositories/branchRepository.js').default,
   *   statusHistory: import('../repositories/statusHistoryRepository.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default,
   *   documents: import('../repositories/documentRepository.js').default,
   *   scores: import('../repositories/scoreRepository.js').default,
   *   approvals?: import('../repositories/approvalRepository.js').default,
   *   revisionRequests?: import('../repositories/revisionRequestRepository.js').default,
   *   confirmations?: import('../repositories/confirmationRepository.js').default,
   *   simulations: import('../repositories/simulationRepository.js').default,
   *   identities: import('../repositories/applicantIdentityRepository.js').default,
   *   parameters?: {get: () => Promise<object>},
   *   requireConfirmation?: boolean,
   *   ruleVersion?: string,
   *   now?: () => number
   * }} deps
   */
  constructor({
    applications,
    properties,
    rates,
    branches,
    statusHistory,
    unitOfWork,
    documents,
    scores,
    approvals,
    revisionRequests,
    confirmations,
    simulations,
    identities,
    parameters,
    requireConfirmation = false,
    ruleVersion = 'v1.0',
    now = Date.now,
  }) {
    this.ruleVersion = ruleVersion;
    this.requireConfirmation = requireConfirmation;
    this.applications = applications;
    this.properties = properties;
    this.rates = rates;
    this.branches = branches;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
    this.documents = documents;
    this.scores = scores;
    this.approvals = approvals;
    this.revisionRequests = revisionRequests;
    this.confirmations = confirmations;
    this.simulations = simulations;
    this.identities = identities;
    this.parameters = parameters ?? staticParameters();
    this.now = now;
  }

  /**
   * I1. Aturan §7.5, urut sesuai prioritas kode error: consent (403), pengajuan
   * aktif (409), lalu aturan bisnis (422). DSR di atas batas TIDAK menolak:
   * pengajuan tetap masuk, tier skor menjadi HIGH, petugas yang memutuskan.
   */
  async createApplication({ actor, input }) {
    const appUsersId = actor.appUsersId;
    if (!actor.dataConsentAt) throw new ConsentRequiredError();

    const active = await this.applications.findActiveByUser(appUsersId);
    if (active) throw new ActiveApplicationExistsError(active.applicationsId);

    const params = await this.parameters.get();
    const { propertiesId, ratesId, branchesId, tenorMonths, dpPercentage } = input;

    const property = await this.properties.findById(propertiesId);
    if (!property || property.status !== PROPERTY_STATUS.AVAILABLE || property.developerActive === false) {
      throw new BusinessRuleError('Properti tersebut sudah tidak tersedia.', { field: 'propertiesId' });
    }
    if (property.unitsRemaining === 0) {
      throw new UnitQuotaExhaustedError({
        field: 'propertiesId',
        unitQuota: property.unitQuota,
        unitsRemaining: 0,
      });
    }
    const rate = await loadActiveRate(this.rates, ratesId, tenorMonths).catch((error) => {
      if (error instanceof NotFoundError) throw new BusinessRuleError('Produk bunga tidak ditemukan.');
      throw error;
    });
    if (this.branches) {
      const branch = await this.branches.findById(branchesId);
      if (!branch || !branch.isActive) {
        throw new BusinessRuleError('Cabang yang dipilih tidak tersedia.', { field: 'branchesId' });
      }
    }

    const ageYears = Application.ageYears(input.birthDate, new Date(this.now()));
    if (ageYears < params.minAgeYears) {
      throw new BusinessRuleError(`Usia pemohon minimal ${params.minAgeYears} tahun.`, {
        field: 'birthDate',
        ageYears,
      });
    }
    if (dpPercentage < params.dpMinPercent || dpPercentage > params.dpMaxPercent) {
      throw new BusinessRuleError(
        `DP minimal ${params.dpMinPercent}% dan maksimal ${params.dpMaxPercent}%.`,
        { field: 'dpPercentage' }
      );
    }
    if (tenorMonths < params.tenorMinMonths || tenorMonths > params.tenorMaxMonths) {
      throw new BusinessRuleError(
        `Tenor harus ${params.tenorMinMonths}–${params.tenorMaxMonths} bulan.`,
        { field: 'tenorMonths' }
      );
    }
    if (!(input.monthlyIncome > 0)) {
      throw new BusinessRuleError('Penghasilan bulanan harus lebih dari nol.', { field: 'monthlyIncome' });
    }

    const reused = await this.#checkReapply(appUsersId, input);
    const { confirmationId } = input;
    if (confirmationId) {
      await this.#assertConfirmationUsable(appUsersId, confirmationId);
    } else if (this.requireConfirmation) {
      throw new ConfirmationRequiredError();
    }

    // Dihitung server, tidak pernah diterima dari body: kalau klien boleh
    // mengirim loanAmount atau snapshot, seluruh guna snapshot hilang.
    const propertyPriceSnapshot = Number(property.price);
    const interestRateSnapshot = Number(rate.interestRate);
    const { loanAmount, monthlyInstallment } = annuity.simulate({
      propertyPrice: propertyPriceSnapshot,
      dpPercentage,
      tenorMonths,
      annualRatePercent: interestRateSnapshot,
    });

    // Ulasan awal dihitung sebelum transaksi: fungsi murni, tidak disimpan.
    const preliminaryReview = preliminaryReviewOf(
      { ...input, monthlyInstallment, existingInstallment: input.existingInstallment ?? 0 },
      { params, ruleVersion: this.ruleVersion, ageYears }
    );

    return this.unitOfWork.run(async (tx) => {
      const applicationNumber = await this.applications.nextApplicationNumber(tx);
      const created = await this.applications.create(
        {
          ...input,
          applicationNumber,
          appUsersId,
          loanAmount,
          propertyPriceSnapshot,
          interestRateSnapshot,
          monthlyInstallment,
          existingInstallment: input.existingInstallment ?? 0,
          status: statusMachine.INITIAL_STATUS,
        },
        tx
      );

      if (confirmationId) {
        // Bersyarat (belum dipakai, masih dalam jendela waktu): dua POST
        // bersamaan dengan confirmationId yang sama, hanya satu yang lolos.
        const used = await this.confirmations.consume(
          {
            confirmationId,
            appUsersId,
            applicationsId: created.applicationsId,
            useWindowSeconds: CONFIRMATION_USE_WINDOW_SECONDS,
          },
          tx
        );
        if (used === 0) throw new ConfirmationNotApprovedError(await this.#unusableReason(confirmationId));
      }

      // Baris riwayat pertama wajib: aturan 7 di gry_cek_validasi
      // mensyaratkan riwayat terakhir sama dengan status pengajuan.
      await this.statusHistory.create(
        {
          applicationsId: created.applicationsId,
          fromStatus: null,
          toStatus: statusMachine.INITIAL_STATUS,
          changedBy: appUsersId,
          actorRole: ACTOR_ROLE.NASABAH,
          notes: input.previousApplicationsId ? 'Pengajuan ulang dibuat nasabah' : null,
        },
        tx
      );

      const reusedDocuments = [];
      for (const doc of reused) {
        const copy = await this.documents.create(
          {
            applicationsId: created.applicationsId,
            docType: doc.docType,
            fileUrl: doc.fileUrl,
            fileName: doc.fileName,
            fileSize: doc.fileSize,
            mimeType: doc.mimeType,
          },
          tx
        );
        await this.statusHistory.create(
          {
            applicationsId: created.applicationsId,
            fromStatus: created.status,
            toStatus: created.status,
            changedBy: appUsersId,
            actorRole: ACTOR_ROLE.NASABAH,
            event: TIMELINE_EVENT.DOCUMENT_UPLOADED,
            docType: doc.docType,
            notes: 'Dipakai ulang dari pengajuan sebelumnya',
          },
          tx
        );
        reusedDocuments.push(documentView(copy));
      }

      return {
        applicationsId: created.applicationsId,
        applicationNumber: created.applicationNumber,
        status: created.status,
        loanAmount: created.loanAmount,
        monthlyInstallment: created.monthlyInstallment,
        submittedAt: created.submittedAt,
        reusedDocuments,
        preliminaryReview,
      };
    });
  }

  /**
   * B1: confirmationId harus milik nasabah ini, APPROVED, dan belum dipakai.
   * Jendela waktu (CONFIRMATION_USE_WINDOW_SECONDS) diperiksa lagi saat
   * consume() dengan jam database.
   */
  async #assertConfirmationUsable(appUsersId, confirmationId) {
    await this.confirmations.expireDueForUser(appUsersId);
    const confirmation = await this.confirmations.findById(confirmationId);
    if (!confirmation || Number(confirmation.appUsersId) !== Number(appUsersId)) {
      throw new ConfirmationNotApprovedError('NOT_FOUND');
    }
    if (confirmation.applicationsId) throw new ConfirmationNotApprovedError('USED');
    if (confirmation.status !== CONFIRMATION_STATUS.APPROVED) {
      throw new ConfirmationNotApprovedError(confirmation.status);
    }
  }

  /** Alasan consume() gagal: sudah dipakai, atau lewat jendela waktu. */
  async #unusableReason(confirmationId) {
    const confirmation = await this.confirmations.findById(confirmationId);
    return confirmation?.applicationsId ? 'USED' : 'EXPIRED';
  }

  /** Aturan 9: ajukan ulang hanya dari pengajuan sendiri yang REJECTED. */
  async #checkReapply(appUsersId, { previousApplicationsId, reuseDocumentIds = [] }) {
    if (!previousApplicationsId) {
      if (reuseDocumentIds.length) {
        throw new BusinessRuleError('Dokumen hanya bisa dipakai ulang saat mengajukan ulang.', {
          field: 'reuseDocumentIds',
        });
      }
      return [];
    }

    const previous = await this.applications.findById(previousApplicationsId);
    if (!previous || !previous.isOwnedBy(appUsersId) || previous.status !== APPLICATION_STATUS.REJECTED) {
      throw new BusinessRuleError('Pengajuan sebelumnya tidak bisa dipakai untuk ajukan ulang.', {
        field: 'previousApplicationsId',
      });
    }

    const unique = [...new Set(reuseDocumentIds)];
    const docs = await this.documents.findLatestByIds(previousApplicationsId, unique);
    const valid = docs.filter((doc) => REUSABLE_DOCUMENT_TYPES.includes(doc.docType));
    const types = new Set(valid.map((doc) => doc.docType));
    if (valid.length !== unique.length || types.size !== valid.length) {
      throw new BusinessRuleError('Hanya KTP dan NPWP versi terbaru yang bisa dipakai ulang.', {
        field: 'reuseDocumentIds',
      });
    }
    return valid;
  }

  /**
   * I2. Penyaringan dipasang server dari token, tidak pernah dari query:
   *   - NASABAH: hanya miliknya (appUsersId dari query diabaikan, bukan
   *     ditolak, supaya satu komponen daftar bisa dipakai semua peran);
   *     PENDING_APPROVAL tampil sebagai UNDER_REVIEW dan tanpa kolom petugas;
   *   - STAFF, APPROVER, CREDIT_ADMIN: hanya cabangnya. branchesId di query
   *     tidak bisa memperluas: cabang lain menghasilkan daftar kosong;
   *   - ADMIN: semua cabang.
   */
  async searchApplications({ actor, filter, page }) {
    const scoped = { ...filter };
    const officer = Boolean(actor.isOfficer?.());
    if (actor.isBranchOfficer?.()) scoped.branchScope = actor.branchesId ?? null;
    if (!officer) {
      scoped.appUsersId = actor.appUsersId;
      scoped.statuses = applicantStatusFilter(scoped.statuses);
      if (scoped.statuses && scoped.statuses.length === 0) return { items: [], total: 0 };
    } else {
      delete scoped.appUsersId;
    }
    scoped.officerView = officer;

    const result = await this.applications.search(scoped, page);
    if (officer) return result;
    return {
      ...result,
      items: result.items.map((item) => ({ ...item, status: statusMachine.statusForApplicant(item.status) })),
    };
  }

  /** I3. Detail bersarang. Skor nasabah diringkas; NIK selalu tersamar. */
  async getApplicationDetail({ actor, id }) {
    const detail = await this.applications.findDetailById(id);
    if (!detail) throw new NotFoundError('Pengajuan tidak ditemukan.');
    // NotFound untuk milik orang lain, bukan Forbidden.
    detail.application.assertVisibleTo(actor);

    const { appUsersId, propertiesId } = detail.application;
    const staffView = Boolean(actor.isOfficer?.());
    const [documents, score, approvals, requestedDocs, identity, simulations, property, params, history] = await Promise.all([
      this.documents.listByApplication(id),
      this.scores.findLatestByApplication(id),
      this.approvals?.listByApplication(id) ?? [],
      this.revisionRequests?.listOpen(id) ?? [],
      this.#readIdentity(appUsersId),
      this.simulations.listByUser(
        appUsersId,
        { relatedPropertiesId: propertiesId },
        { page: 1, pageSize: RELATED_SIMULATION_LIMIT }
      ),
      this.properties?.findById(propertiesId) ?? null,
      this.parameters.get(),
      staffView && this.statusHistory ? this.statusHistory.listByApplication(id) : [],
    ]);

    const application = staffView
      ? detail.application
      : applicantApplicationView(detail.application);
    const result = {
      ...detail,
      application,
      // A1/A2: kuota dan koordinat properti saat ini.
      property: {
        ...detail.property,
        unitQuota: property?.unitQuota ?? null,
        unitsRemaining: property?.unitsRemaining ?? null,
        latitude: property?.latitude ?? null,
        longitude: property?.longitude ?? null,
      },
      applicant: { ...detail.applicant, nikMasked: maskNik(identity?.ktp?.nik ?? null) },
      documents: documentsView(documents, requestedDocs ?? []),
      score: staffView ? scoreView(score) : nasabahScoreView(score),
      // Per status, sama untuk semua role. Catatan internal analis dan pemutus
      // tidak pernah ada di sini; petugas membacanya di `internal`.
      decision: decisionFor(detail.application, approvals ?? []),
      requestedDocs: (requestedDocs ?? []).map((item) => ({ docType: item.docType, reason: item.reason })),
      revisionDueDate: detail.application.revisionDueDate,
      simulations: simulations.items,
      // STAFF/ADMIN juga menerima angka skor perkiraan; nasabah hanya tier, DSR, dan penjelasan.
      preliminaryReview: preliminaryReviewOf(detail.application, {
        params,
        ruleVersion: this.ruleVersion,
        includeScore: staffView,
        at: new Date(this.now()),
      }),
    };

    if (staffView) {
      result.internal = internalView(detail.application, approvals ?? [], history ?? [], {
        propertyUnavailable: isPropertyUnavailable(detail.application.status, property),
      });
    }

    // Identitas hasil ekstraksi KTP/NPWP untuk analis dan pemutus (keputusan
    // 35 §13 no. 4: pemutus menilai berkas yang sama), dengan NIK tersamar.
    if (actor.isStaff?.() || actor.isApprover?.()) {
      result.applicant.identity = identity?.ktp?.nik
        ? { ...identity, ktp: { ...identity.ktp, nik: maskNik(identity.ktp.nik) } }
        : identity;
    }
    return result;
  }

  /** Gagal membaca identitas tidak boleh membuat detail pengajuan tidak terbuka. */
  async #readIdentity(appUsersId) {
    if (!this.identities) return null;
    try {
      return await this.identities.findByUserId(appUsersId);
    } catch (error) {
      logger.error({ err: error }, 'gagal membaca data identitas pemohon');
      return null;
    }
  }

  /** M1. */
  async getApplicationTimeline({ actor, id }) {
    const application = await this.applications.findById(id);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);
    const rows = await this.statusHistory.listByApplication(id);
    // Nasabah tidak melihat bolak-balik analis <-> pemutus (35 §5).
    return actor.isOfficer?.() ? rows : applicantTimeline(rows);
  }

  /**
   * I4. Minta konfirmasi pengajuan. Semua status disimpan dan dibaca dari
   * gry_app_confirmations; tidak ada lagi persetujuan otomatis berbasis waktu.
   *
   * - WONDR_PIN + wondrConfirmationToken: nasabah sudah lolos PIN di aplikasi
   *   (M). Baris baru langsung APPROVED, dan permintaan WONDR_PUSH yang masih
   *   menunggu untuk pengajuan yang sama ikut disetujui -- itulah jawaban atas
   *   push yang dikirim dari web (W polling I5).
   * - Selain itu baris PENDING; kedaluwarsa setelah TTL (jam database).
   */
  async requestConfirmation({ actor, id, channel, wondrConfirmationToken }) {
    const application = await this.#loadOwned(actor, id);
    // Sudah diputus (termasuk APPROVED yang tidak lagi final): tidak bisa dikonfirmasi.
    if (application.isDecided()) {
      throw new InvalidStateTransitionError(application.status, application.status);
    }

    const approvedNow = channel === CONFIRMATION_CHANNEL.WONDR_PIN && Boolean(wondrConfirmationToken);
    const create = async (tx) => {
      await this.confirmations.expireDue(id, tx);
      const confirmation = await this.confirmations.create(
        {
          confirmationId: `cf-${id}-${this.now()}`,
          applicationsId: id,
          appUsersId: actor.appUsersId,
          channel,
          status: approvedNow ? CONFIRMATION_STATUS.APPROVED : CONFIRMATION_STATUS.PENDING,
          ttlSeconds: CONFIRMATION_TTL_SECONDS,
        },
        tx
      );
      if (approvedNow) await this.confirmations.approvePending(id, tx);
      return confirmation;
    };
    const confirmation = await this.unitOfWork.run(create);
    return confirmationView(confirmation);
  }

  /** I5. Status apa adanya dari database; PENDING lewat expiresAt -> EXPIRED. */
  async getConfirmation({ actor, id, confirmationId }) {
    await this.#loadOwned(actor, id);
    let confirmation = await this.confirmations.findById(confirmationId);
    if (!confirmation || Number(confirmation.applicationsId) !== Number(id)) {
      throw new NotFoundError('Konfirmasi tidak ditemukan.');
    }
    if (confirmation.status === CONFIRMATION_STATUS.PENDING) {
      await this.confirmations.expireDue(id);
      confirmation = await this.confirmations.findById(confirmationId);
    }
    return confirmationView(confirmation);
  }

  /**
   * B1. Konfirmasi wondr SEBELUM pengajuan dibuat. Aturannya sama dengan I4:
   * WONDR_PIN + wondrConfirmationToken langsung APPROVED (dan ikut menyetujui
   * WONDR_PUSH milik nasabah yang masih menunggu); selain itu PENDING.
   * confirmationId yang APPROVED dikirim di body POST /applications.
   */
  async requestPreConfirmation({ actor, channel, wondrConfirmationToken }) {
    const active = await this.applications.findActiveByUser(actor.appUsersId);
    if (active) throw new ActiveApplicationExistsError(active.applicationsId);

    const approvedNow = channel === CONFIRMATION_CHANNEL.WONDR_PIN && Boolean(wondrConfirmationToken);
    const confirmation = await this.unitOfWork.run(async (tx) => {
      await this.confirmations.expireDueForUser(actor.appUsersId, tx);
      const created = await this.confirmations.create(
        {
          // Acak, bukan berurutan: id ini menjadi bukti persetujuan di POST /applications.
          confirmationId: `cf-${crypto.randomUUID()}`,
          appUsersId: actor.appUsersId,
          channel,
          status: approvedNow ? CONFIRMATION_STATUS.APPROVED : CONFIRMATION_STATUS.PENDING,
          ttlSeconds: CONFIRMATION_TTL_SECONDS,
        },
        tx
      );
      if (approvedNow) await this.confirmations.approvePendingForUser(actor.appUsersId, tx);
      return created;
    });
    return confirmationView(confirmation);
  }

  /** B1. Status konfirmasi sebelum pengajuan; PENDING lewat expiresAt -> EXPIRED. */
  async getPreConfirmation({ actor, confirmationId }) {
    let confirmation = await this.confirmations.findById(confirmationId);
    if (!confirmation || Number(confirmation.appUsersId) !== Number(actor.appUsersId)) {
      throw new NotFoundError('Konfirmasi tidak ditemukan.');
    }
    if (confirmation.status === CONFIRMATION_STATUS.PENDING && !confirmation.applicationsId) {
      await this.confirmations.expireDueForUser(actor.appUsersId);
      confirmation = await this.confirmations.findById(confirmationId);
    }
    return confirmationView(confirmation);
  }

  async #loadOwned(actor, id) {
    const application = await this.applications.findById(id);
    if (!application || !application.isOwnedBy(actor.appUsersId)) {
      throw new NotFoundError('Pengajuan tidak ditemukan.');
    }
    return application;
  }
}

/** Pengajuan untuk nasabah: status internal disamarkan, hitungan pemutus dibuang. */
function applicantApplicationView(application) {
  // eslint-disable-next-line no-unused-vars
  const { approverRevisionCount, ...rest } = application.toJSON();
  return { ...rest, status: statusMachine.statusForApplicant(application.status) };
}

function confirmationView(c) {
  return {
    confirmationId: c.confirmationId,
    status: c.status,
    channel: c.channel,
    // B1: terisi setelah dipakai POST /applications.
    applicationsId: c.applicationsId ?? null,
    expiresAt: c.expiresAt,
    decidedAt: c.decidedAt ?? null,
  };
}

export default ApplicationService;
