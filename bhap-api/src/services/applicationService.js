import * as annuity from '../rules/annuity.js';
import * as statusMachine from '../rules/statusMachine.js';
import Application from '../models/Application.js';
import { NotFoundError, BusinessRuleError } from '../errors/index.js';
import { PROPERTY_STATUS, APPLICANT_MIN_AGE_YEARS } from '../constants.js';
import { loadActiveRate } from './shared/loadActiveRate.js';
import logger from '../utils/logger.js';

const RELATED_SIMULATION_LIMIT = 10;

/**
 * Pengajuan KPR: dibuat, dicari, dibaca, dan ditelusuri.
 * Verifikasi dokumen, scoring, dan keputusan ada di folder documents/, scoring/, decisions/.
 */

class ApplicationService {
  /**
   * @param {{
   *   applications: import('../repositories/applicationRepository.js').default,
   *   properties: import('../repositories/propertyRepository.js').default,
   *   rates: import('../repositories/rateRepository.js').default,
   *   statusHistory: import('../repositories/statusHistoryRepository.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default,
   *   documents: import('../repositories/documentRepository.js').default,
   *   scores: import('../repositories/scoreRepository.js').default,
   *   simulations: import('../repositories/simulationRepository.js').default,
   *   identities: import('../repositories/applicantIdentityRepository.js').default
   * }} deps
   */
  constructor({
    applications,
    properties,
    rates,
    statusHistory,
    unitOfWork,
    documents,
    scores,
    simulations,
    identities,
  }) {
    this.applications = applications;
    this.properties = properties;
    this.rates = rates;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
    this.documents = documents;
    this.scores = scores;
    this.simulations = simulations;
    this.identities = identities;
  }

  async createApplication({ appUsersId, propertiesId, ratesId, tenorMonths, dpPercentage, ...applicant }) {
    const property = await this.properties.findById(propertiesId);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');

    if (property.status !== PROPERTY_STATUS.AVAILABLE) {
      throw new BusinessRuleError('Properti tersebut sudah tidak tersedia.');
    }

    const rate = await loadActiveRate(this.rates, ratesId, tenorMonths);

    const ageYears = Application.ageYears(applicant.birthDate);
    if (ageYears < APPLICANT_MIN_AGE_YEARS) {
      throw new BusinessRuleError(
        `Usia pemohon minimal ${APPLICANT_MIN_AGE_YEARS} tahun.`,
        { ageYears }
      );
    }

    // Nilai berikut dihitung server, tidak pernah diterima dari body. Kalau
    // klien boleh mengirim loanAmount atau snapshot, seluruh gunanya snapshot
    // dan validasi harga hilang.
    const propertyPriceSnapshot = property.price;
    const interestRateSnapshot = rate.interestRate;
    const loanAmount = annuity.loanAmountFromPrice({
      propertyPrice: propertyPriceSnapshot,
      dpPercentage,
    });
    const monthlyInstallment = annuity.monthlyInstallment({
      principal: loanAmount,
      annualRatePercent: interestRateSnapshot,
      tenorMonths,
    });

    // Pengajuan dan baris riwayat pertamanya ditulis dalam satu transaksi.
    // Baris riwayat bukan pelengkap: aturan 7 di gry_cek_validasi mensyaratkan
    // riwayat terakhir sama dengan status pengajuan, jadi pengajuan tanpa
    // riwayat langsung terbaca sebagai data bermasalah.
    return this.unitOfWork.run(async (tx) => {
      const applicationNumber = await this.applications.nextApplicationNumber(tx);

      const created = await this.applications.create(
        {
          applicationNumber,
          appUsersId,
          propertiesId,
          ratesId,
          loanAmount,
          tenorMonths,
          dpPercentage,
          propertyPriceSnapshot,
          interestRateSnapshot,
          monthlyInstallment,
          monthlyIncome: applicant.monthlyIncome,
          existingInstallment: applicant.existingInstallment ?? 0,
          birthDate: applicant.birthDate,
          employmentStatus: applicant.employmentStatus,
          employmentDurationMonths: applicant.employmentDurationMonths,
          status: statusMachine.INITIAL_STATUS,
        },
        tx
      );

      await this.statusHistory.create(
        {
          applicationsId: created.applicationsId,
          fromStatus: null,
          toStatus: statusMachine.INITIAL_STATUS,
          changedBy: appUsersId,
          notes: 'Pengajuan dibuat nasabah',
        },
        tx
      );

      return created;
    });
  }

  /**
   * Satu endpoint, tiga perilaku berdasarkan peran.
   *
   * Untuk NASABAH, penyaringan app_users_id dipasang server dari token dan
   * tidak bisa dilewati. Filter appUsersId dari query string diabaikan --
   * diabaikan, bukan ditolak, supaya satu komponen daftar di FE bisa dipakai
   * ketiga peran. Kalau klien bisa mengirim appUsersId lalu server
   * mempercayainya, nasabah mana pun bisa membaca pengajuan orang lain dengan
   * mengganti satu angka.
   */
  async searchApplications({ actor, filter, page }) {
    const scoped = { ...filter };

    if (!actor.canSeeAllApplications()) {
      scoped.appUsersId = actor.appUsersId;
    }

    return this.applications.search(scoped, page);
  }

  async getApplicationDetail({ actor, id }) {
    const detail = await this.applications.findDetailById(id);
    if (!detail) throw new NotFoundError('Pengajuan tidak ditemukan.');

    // Melempar NotFoundError untuk milik orang lain, bukan ForbiddenError.
    detail.application.assertVisibleTo(actor);

    const { appUsersId, propertiesId } = detail.application;
    const [documents, score, simulations] = await Promise.all([
      this.documents.listByApplication(id),
      this.scores.findLatestByApplication(id),
      // Simulasi tersimpan milik pemohon: untuk properti ini, ditambah yang
      // tidak mengacu properti mana pun (umumnya cek kemampuan).
      this.simulations.listByUser(
        appUsersId,
        { relatedPropertiesId: propertiesId },
        { page: 1, pageSize: RELATED_SIMULATION_LIMIT }
      ),
    ]);

    const result = { ...detail, documents, score, simulations: simulations.items };

    // Data identitas hasil ekstraksi KTP/NPWP hanya untuk STAFF. Untuk peran
    // lain field-nya tidak ada sama sekali, dan kolomnya tidak dibaca.
    if (actor.isStaff()) {
      result.applicant = { ...detail.applicant, identity: await this.#readIdentity(appUsersId) };
    }

    return result;
  }

  /** Gagal membaca identitas tidak boleh membuat detail pengajuan tidak terbuka. */
  async #readIdentity(appUsersId) {
    try {
      return await this.identities.findByUserId(appUsersId);
    } catch (error) {
      logger.error(
        { err: error },
        'gagal membaca data identitas (sql/09-identitas-pemohon.sql sudah dijalankan?)'
      );
      return null;
    }
  }

  async getApplicationTimeline({ actor, id }) {
    const application = await this.applications.findById(id);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    return this.statusHistory.listByApplication(id);
  }
}

export default ApplicationService;
