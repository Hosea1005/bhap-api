'use strict';

const annuity = require('../../domain/services/annuity');
const statusMachine = require('../../domain/services/statusMachine');
const Application = require('../../domain/entities/Application');
const { loadActiveRate } = require('./simulations');
const { NotFoundError, BusinessRuleError } = require('../../domain/errors');
const { PROPERTY_STATUS, APPLICANT_MIN_AGE_YEARS } = require('../../domain/constants');

/**
 * Pengajuan KPR: dibuat, dicari, dibaca, dan ditelusuri.
 * Verifikasi dokumen, scoring, dan keputusan ada di review.js.
 */

class CreateApplication {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   properties: import('../../domain/ports').PropertyRepository,
   *   rates: import('../../domain/ports').RateRepository,
   *   statusHistory: import('../../domain/ports').StatusHistoryRepository,
   *   unitOfWork: import('../../domain/ports').UnitOfWork
   * }} deps
   */
  constructor({ applications, properties, rates, statusHistory, unitOfWork }) {
    this.applications = applications;
    this.properties = properties;
    this.rates = rates;
    this.statusHistory = statusHistory;
    this.unitOfWork = unitOfWork;
  }

  async execute({ appUsersId, propertiesId, ratesId, tenorMonths, dpPercentage, ...applicant }) {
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
}

class SearchApplications {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository
   * }} deps
   */
  constructor({ applications }) {
    this.applications = applications;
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
  async execute({ actor, filter, page }) {
    const scoped = { ...filter };

    if (!actor.canSeeAllApplications()) {
      scoped.appUsersId = actor.appUsersId;
    }

    return this.applications.search(scoped, page);
  }
}

class GetApplicationDetail {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   documents: import('../../domain/ports').DocumentRepository,
   *   scores: import('../../domain/ports').ScoreRepository
   * }} deps
   */
  constructor({ applications, documents, scores }) {
    this.applications = applications;
    this.documents = documents;
    this.scores = scores;
  }

  async execute({ actor, id }) {
    const detail = await this.applications.findDetailById(id);
    if (!detail) throw new NotFoundError('Pengajuan tidak ditemukan.');

    // Melempar NotFoundError untuk milik orang lain, bukan ForbiddenError.
    detail.application.assertVisibleTo(actor);

    const [documents, score] = await Promise.all([
      this.documents.listByApplication(id),
      this.scores.findLatestByApplication(id),
    ]);

    return { ...detail, documents, score };
  }
}

class GetApplicationTimeline {
  /**
   * @param {{
   *   applications: import('../../domain/ports').ApplicationRepository,
   *   statusHistory: import('../../domain/ports').StatusHistoryRepository
   * }} deps
   */
  constructor({ applications, statusHistory }) {
    this.applications = applications;
    this.statusHistory = statusHistory;
  }

  async execute({ actor, id }) {
    const application = await this.applications.findById(id);
    if (!application) throw new NotFoundError('Pengajuan tidak ditemukan.');
    application.assertVisibleTo(actor);

    return this.statusHistory.listByApplication(id);
  }
}

module.exports = {
  CreateApplication,
  SearchApplications,
  GetApplicationDetail,
  GetApplicationTimeline,
};
