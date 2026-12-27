import * as statusMachine from '../rules/statusMachine.js';
import { akadScheduleProblem, sameInstant, completionProblem } from '../rules/akadSchedule.js';
import { finalDecisionOf } from '../rules/applicantView.js';
import {
  NotFoundError,
  InvalidStateTransitionError,
  ValidationError,
  BusinessRuleError,
  ConflictError,
} from '../errors/index.js';
import {
  APPLICATION_STATUS as S,
  ACTOR_ROLE,
  AKAD_SCHEDULE_STATUS,
  TIMELINE_EVENT,
  CREDIT_LETTER_VALID_DAYS,
  ROLES,
} from '../constants.js';
import { formatAkadWib, formatShortDateWib, letterNumberFor } from '../models/akad.js';
import { maskNik } from './shared/views.js';
import logger from '../utils/logger.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const rupiah = (value) => `Rp${Math.round(Number(value ?? 0)).toLocaleString('id-ID')}`;
const percent = (value) => `${String(Math.round(Number(value) * 100) / 100).replace('.', ',')}%`;

/** 'bayu@example.com' -> 'bay***@example.com' (35 §8). */
function maskEmailForLetter(email) {
  if (!email) return '-';
  const at = String(email).indexOf('@');
  if (at < 1) return '***';
  return `${String(email).slice(0, Math.min(3, at))}***${String(email).slice(at)}`;
}

/**
 * Akad kredit dan SPK (dokumen 35 §3 R1-R4, §8), oleh Administrasi Kredit.
 *
 *   R1 POST  .../akad              APPROVED -> AKAD_SCHEDULED, jadwal ACTIVE + SPK v1
 *   R2 PATCH .../akad RESCHEDULE   jadwal lama RESCHEDULED, jadwal baru ACTIVE + SPK versi berikut
 *   R2 PATCH .../akad COMPLETE     jadwal DONE, AKAD_SCHEDULED -> COMPLETED
 *   R3 GET   .../akad              AkadDetail (nasabah: tanpa riwayat, alasan, dan nama petugas)
 *   R4 GET   .../credit-letter     isi PDF versi terbaru
 *
 * decided_at TIDAK diubah dari APPROVED sampai COMPLETED: itu waktu keputusan
 * pemutus (statusMachine.decidedAtChange -> 'keep').
 *
 * PDF dibuat dan disimpan SEBELUM transaksi, supaya koneksi database tidak
 * tertahan selama render dan upload. Bila transaksinya gagal, berkasnya
 * dihapus. PDF gagal dibuat = seluruh aksi gagal: tidak ada jadwal tanpa SPK.
 */
class AkadService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   akadSchedules: import('../repositories/akadScheduleRepository.js').default,
   *   creditLetters: import('../repositories/creditLetterRepository.js').default,
   *   branches: import('../repositories/branchRepository.js').default,
   *   approvals: import('../repositories/approvalRepository.js').default,
   *   properties: import('../repositories/propertyRepository.js').default,
   *   statusHistory: import('../repositories/statusHistoryRepository.js').default,
   *   identities?: import('../repositories/applicantIdentityRepository.js').default,
   *   fileStorage: import('../integrations/storage/FileStorage.js').default,
   *   letterRenderer: {render: (letter: object) => Promise<Buffer>},
   *   unitOfWork: import('../database/UnitOfWork.js').default,
   *   numberPrefix?: string,
   *   now?: () => number
   * }} deps
   */
  constructor({
    applications,
    akadSchedules,
    creditLetters,
    branches,
    approvals,
    properties,
    statusHistory,
    identities,
    fileStorage,
    letterRenderer,
    unitOfWork,
    numberPrefix = 'KPR',
    now = Date.now,
  }) {
    this.applications = applications;
    this.akadSchedules = akadSchedules;
    this.creditLetters = creditLetters;
    this.branches = branches;
    this.approvals = approvals;
    this.properties = properties;
    this.statusHistory = statusHistory;
    this.identities = identities;
    this.fileStorage = fileStorage;
    this.letterRenderer = letterRenderer;
    this.unitOfWork = unitOfWork;
    this.numberPrefix = numberPrefix;
    this.now = now;
  }

  /** R1. Urutan: pengajuan terlihat (404), status APPROVED (409), isi (400). */
  async scheduleAkad({ actor, applicationsId, scheduledAt, branchesId, notaryName, notes }) {
    const application = await this.#loadVisible(actor, applicationsId);
    if (application.status !== S.APPROVED) {
      throw new InvalidStateTransitionError(
        application.status,
        S.AKAD_SCHEDULED,
        'Akad hanya bisa dijadwalkan untuk pengajuan yang sudah disetujui dan belum dijadwalkan.'
      );
    }
    this.#assertScheduleRules(scheduledAt);
    const branch = await this.#activeBranch(branchesId);

    const letterNumber = letterNumberFor(application.applicationNumber, this.numberPrefix);
    const stored = await this.#issueLetter({
      actor, application, letterNumber, version: 1,
      schedule: { scheduledAt, branch, notaryName, notes },
    });

    const from = application.status;
    await this.#withLetterCleanup(stored, () =>
      this.unitOfWork.run(async (tx) => {
        const moved = await this.applications.transitionStatus(
          applicationsId, from, S.AKAD_SCHEDULED, statusMachine.decidedAtChange(from, S.AKAD_SCHEDULED), tx
        );
        if (moved === 0) throw new InvalidStateTransitionError(from, S.AKAD_SCHEDULED);

        const akadSchedulesId = await this.akadSchedules.create(
          { applicationsId, scheduledAt, branchesId: branch.branchesId, notaryName, notes, createdBy: actor.appUsersId },
          tx
        );
        await this.creditLetters.create(
          { applicationsId, letterNumber, version: 1, storagePath: stored.storageKey, akadSchedulesId, generatedBy: actor.appUsersId },
          tx
        );
        await this.statusHistory.create(
          {
            applicationsId,
            fromStatus: from,
            toStatus: S.AKAD_SCHEDULED,
            changedBy: actor.appUsersId,
            actorRole: ACTOR_ROLE.CREDIT_ADMIN,
            notes: `Akad ${formatAkadWib(scheduledAt)} di ${branch.name}.`,
            akad: { scheduledAt, branchName: branch.name },
          },
          tx
        );
      })
    );

    return this.getAkad({ actor, applicationsId });
  }

  /**
   * R2 RESCHEDULE. Semua field dikirim ulang ditambah reason. Bila waktunya
   * sama dengan jadwal yang berlaku (dibandingkan sebagai waktu), aturan H+3,
   * hari kerja, dan jam tidak diperiksa: salah ketik di catatan atau notaris
   * tetap bisa diperbaiki menjelang akad.
   */
  async rescheduleAkad({ actor, applicationsId, scheduledAt, branchesId, notaryName, notes, reason }) {
    const { application, current } = await this.#loadScheduled(actor, applicationsId);
    if (!sameInstant(scheduledAt, current.scheduledAt)) this.#assertScheduleRules(scheduledAt);
    const branch = await this.#activeBranch(branchesId);

    const latest = await this.creditLetters.findLatest(applicationsId);
    const letterNumber = latest?.letterNumber ?? letterNumberFor(application.applicationNumber, this.numberPrefix);
    const version = Number(latest?.version ?? 0) + 1;
    const stored = await this.#issueLetter({
      actor, application, letterNumber, version,
      schedule: { scheduledAt, branch, notaryName, notes },
    });

    // Notifikasi hanya bila waktu atau tempat berubah; catatan/notaris saja
    // cukup tercatat di riwayat dan SPK baru.
    const moved = !sameInstant(scheduledAt, current.scheduledAt) ||
      Number(branch.branchesId) !== Number(current.branch.branchesId);

    await this.#withLetterCleanup(stored, () =>
      this.unitOfWork.run(async (tx) => {
        // Status tidak berubah, jadi yang dikunci baris jadwal ACTIVE (35 §11).
        // Harus sebelum baris baru dibuat: hanya boleh satu ACTIVE.
        const closed = await this.akadSchedules.closeActive(current.akadSchedulesId, AKAD_SCHEDULE_STATUS.RESCHEDULED, tx);
        if (closed === 0) throw new InvalidStateTransitionError(S.AKAD_SCHEDULED, S.AKAD_SCHEDULED);

        const akadSchedulesId = await this.akadSchedules.create(
          { applicationsId, scheduledAt, branchesId: branch.branchesId, notaryName, notes, reason, createdBy: actor.appUsersId },
          tx
        );
        await this.creditLetters.create(
          { applicationsId, letterNumber, version, storagePath: stored.storageKey, akadSchedulesId, generatedBy: actor.appUsersId },
          tx
        );
        await this.statusHistory.create(
          {
            applicationsId,
            fromStatus: S.AKAD_SCHEDULED,
            toStatus: S.AKAD_SCHEDULED,
            changedBy: actor.appUsersId,
            actorRole: ACTOR_ROLE.CREDIT_ADMIN,
            event: TIMELINE_EVENT.AKAD_RESCHEDULED,
            notes: `Menjadi ${formatAkadWib(scheduledAt)} di ${branch.name}. Alasan: ${reason}`,
            akad: { scheduledAt, branchName: branch.name },
            notify: moved,
          },
          tx
        );
      })
    );

    return this.getAkad({ actor, applicationsId });
  }

  /** R2 COMPLETE. Boleh sejak tanggal akad (WIB); terlalu cepat 422. */
  async completeAkad({ actor, applicationsId }) {
    const { application, current } = await this.#loadScheduled(actor, applicationsId);
    const problem = completionProblem(current.scheduledAt, new Date(this.now()));
    if (problem) throw new BusinessRuleError(problem, { field: 'action' });

    const from = application.status;
    await this.unitOfWork.run(async (tx) => {
      const closed = await this.akadSchedules.closeActive(current.akadSchedulesId, AKAD_SCHEDULE_STATUS.DONE, tx);
      if (closed === 0) throw new InvalidStateTransitionError(from, S.COMPLETED);
      const moved = await this.applications.transitionStatus(
        applicationsId, from, S.COMPLETED, statusMachine.decidedAtChange(from, S.COMPLETED), tx
      );
      if (moved === 0) throw new InvalidStateTransitionError(from, S.COMPLETED);
      await this.statusHistory.create(
        {
          applicationsId,
          fromStatus: from,
          toStatus: S.COMPLETED,
          changedBy: actor.appUsersId,
          actorRole: ACTOR_ROLE.CREDIT_ADMIN,
          notes: 'Akad kredit selesai.',
        },
        tx
      );
    });

    return this.getAkad({ actor, applicationsId });
  }

  /**
   * R3. Belum dijadwalkan: 200 dengan current null. Nasabah: history selalu
   * [], reason dan createdByName null, PENDING_APPROVAL tampil UNDER_REVIEW.
   */
  async getAkad({ actor, applicationsId }) {
    const application = await this.#loadVisible(actor, applicationsId);
    const [schedules, letter] = await Promise.all([
      this.akadSchedules.listByApplication(applicationsId),
      this.creditLetters.findLatest(applicationsId),
    ]);
    const officer = Boolean(actor.isOfficer?.());

    const current =
      schedules.find((item) => item.status === AKAD_SCHEDULE_STATUS.ACTIVE) ??
      schedules.find((item) => item.status === AKAD_SCHEDULE_STATUS.DONE) ??
      null;
    const history = officer ? schedules.filter((item) => item !== current) : [];

    return {
      applicationsId: application.applicationsId,
      status: officer ? application.status : statusMachine.statusForApplicant(application.status),
      current: current ? scheduleView(current, { officer }) : null,
      history: history.map((item) => scheduleView(item, { officer })),
      creditLetter: letter
        ? { letterNumber: letter.letterNumber, version: Number(letter.version), generatedAt: letter.generatedAt }
        : null,
    };
  }

  /** R4. 404 bila SPK belum terbit atau pengajuan tidak terlihat. */
  async downloadCreditLetter({ actor, applicationsId }) {
    await this.#loadVisible(actor, applicationsId);
    const letter = await this.creditLetters.findLatest(applicationsId);
    if (!letter) throw new NotFoundError('SPK belum diterbitkan.');
    const stream = await this.fileStorage.readStream(letter.storagePath);
    return {
      stream,
      mimeType: 'application/pdf',
      fileName: `${letter.letterNumber}-v${letter.version}.pdf`,
    };
  }

  // ------------------------------------------------------------------ util

  async #loadVisible(actor, applicationsId) {
    const application = await this.applications.findById(applicationsId);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);
    return application;
  }

  async #loadScheduled(actor, applicationsId) {
    const application = await this.#loadVisible(actor, applicationsId);
    const notScheduled = () =>
      new InvalidStateTransitionError(application.status, application.status, 'Pengajuan ini tidak sedang menunggu akad.');
    if (application.status !== S.AKAD_SCHEDULED) throw notScheduled();
    const schedules = await this.akadSchedules.listByApplication(applicationsId);
    const current = schedules.find((item) => item.status === AKAD_SCHEDULE_STATUS.ACTIVE);
    if (!current) throw notScheduled();
    return { application, current };
  }

  #assertScheduleRules(scheduledAt) {
    const problem = akadScheduleProblem(scheduledAt, new Date(this.now()));
    if (problem) {
      throw new ValidationError(problem, [{ field: 'scheduledAt', issue: 'invalid', message: problem }]);
    }
  }

  async #activeBranch(branchesId) {
    const branch = await this.branches.findById(branchesId);
    if (!branch || !branch.isActive) {
      const message = 'Cabang tidak ditemukan atau sudah tidak aktif.';
      throw new ValidationError(message, [{ field: 'branchesId', issue: 'invalid', message }]);
    }
    return branch;
  }

  /** Bangun PDF lalu simpan; gagal di sini = seluruh aksi gagal. */
  async #issueLetter({ actor, application, letterNumber, version, schedule }) {
    const letter = await this.#composeLetter({ actor, application, letterNumber, version, schedule });
    const buffer = await this.letterRenderer.render(letter);
    return this.fileStorage.save(buffer, {
      prefix: `spk-${application.applicationsId}-v${version}`,
      extension: '.pdf',
    });
  }

  /**
   * Transaksi gagal -> berkas PDF dihapus. Pelanggaran unique (jadwal ACTIVE
   * kedua, atau versi SPK kembar karena dua petugas bersamaan) dijawab 409.
   */
  async #withLetterCleanup(stored, work) {
    try {
      return await work();
    } catch (error) {
      await this.fileStorage.remove(stored.storageKey).catch((removeError) => {
        logger.warn({ err: removeError }, 'gagal menghapus PDF SPK sesudah transaksi gagal');
      });
      if (error instanceof ConflictError) {
        throw new InvalidStateTransitionError(S.AKAD_SCHEDULED, S.AKAD_SCHEDULED);
      }
      throw error;
    }
  }

  /** Data SPK (35 §8). Tanpa catatan internal dan skor. */
  async #composeLetter({ actor, application, letterNumber, version, schedule }) {
    const id = application.applicationsId;
    const [detail, property, approvals, identity] = await Promise.all([
      this.applications.findDetailById(id),
      this.properties.findById(application.propertiesId),
      this.approvals.listByApplication(id),
      this.#readIdentity(application.appUsersId),
    ]);
    const decision = finalDecisionOf(S.APPROVED, approvals);
    const issuedAt = new Date(this.now());
    const plafon = decision?.approvedAmount ?? Number(application.loanAmount);
    const installment = decision?.approvedInstallment ?? Number(application.monthlyInstallment);
    const price = Number(application.propertyPriceSnapshot);
    const dp = price * (Number(application.dpPercentage) / 100);

    const approvedBy =
      decision?.actorRole === ROLES.APPROVER
        ? `Disetujui oleh: ${decision.reviewerName ?? '-'}, ${formatAkadWib(application.decidedAt ?? decision.createdAt)}`
        : 'Disetujui oleh analis (alur lama)';

    return {
      letterNumber,
      version,
      applicationNumber: application.applicationNumber,
      issuedAt: formatShortDateWib(issuedAt),
      validUntil: formatShortDateWib(new Date(issuedAt.getTime() + CREDIT_LETTER_VALID_DAYS * DAY_MS)),
      applicant: {
        name: detail?.applicant?.name ?? '-',
        nikMasked: maskNik(identity?.ktp?.nik ?? null) ?? '-',
        emailMasked: maskEmailForLetter(detail?.applicant?.email),
      },
      property: {
        name: property?.name ?? detail?.property?.name ?? '-',
        address: [property?.address, property?.area ?? detail?.property?.area, property?.city ?? detail?.property?.city]
          .filter(Boolean)
          .join(', ') || '-',
        price: rupiah(price),
      },
      credit: {
        plafon: rupiah(plafon),
        downPayment: `${rupiah(dp)} (${percent(application.dpPercentage)})`,
        tenor: `${application.tenorMonths} bulan`,
        interestRate: percent(application.interestRateSnapshot),
        installment: rupiah(installment),
      },
      akad: {
        when: formatAkadWib(schedule.scheduledAt),
        branch: schedule.branch.name,
        branchAddress: [schedule.branch.address, schedule.branch.city].filter(Boolean).join(', ') || '-',
        notary: schedule.notaryName,
      },
      notes: schedule.notes,
      approvedBy,
      issuedBy: actor.name ?? '-',
    };
  }

  async #readIdentity(appUsersId) {
    if (!this.identities) return null;
    try {
      return await this.identities.findByUserId(appUsersId);
    } catch (error) {
      // NIK tidak terbaca -> dicetak '-', SPK tetap terbit.
      logger.error({ err: error }, 'gagal membaca identitas pemohon untuk SPK');
      return null;
    }
  }
}

function scheduleView(item, { officer }) {
  return {
    akadSchedulesId: item.akadSchedulesId,
    scheduledAt: item.scheduledAt,
    branch: item.branch,
    notaryName: item.notaryName,
    notes: item.notes,
    status: item.status,
    createdAt: item.createdAt,
    reason: officer ? item.reason ?? null : null,
    createdByName: officer ? item.createdByName ?? null : null,
  };
}

export { maskEmailForLetter };
export default AkadService;
