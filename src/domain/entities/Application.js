'use strict';

const statusMachine = require('../services/statusMachine');
const { NotFoundError } = require('../errors');

/**
 * Pengajuan KPR.
 *
 * Kolom *Snapshot membekukan harga properti dan bunga pada saat pengajuan
 * dibuat, sehingga perubahan data master tidak pernah mengubah pengajuan yang
 * sedang berjalan. Itu sebabnya PATCH /rates/:id boleh mengubah tabel master
 * tanpa logika pelindung tambahan.
 */
class Application {
  constructor(props) {
    this.applicationsId = props.applicationsId;
    this.applicationNumber = props.applicationNumber;
    this.appUsersId = props.appUsersId;
    this.propertiesId = props.propertiesId;
    this.ratesId = props.ratesId;
    this.loanAmount = props.loanAmount;
    this.tenorMonths = props.tenorMonths;
    this.dpPercentage = props.dpPercentage;
    this.propertyPriceSnapshot = props.propertyPriceSnapshot;
    this.interestRateSnapshot = props.interestRateSnapshot;
    this.monthlyInstallment = props.monthlyInstallment;
    this.monthlyIncome = props.monthlyIncome;
    this.existingInstallment = props.existingInstallment ?? 0;
    this.birthDate = props.birthDate;
    this.employmentStatus = props.employmentStatus;
    this.employmentDurationMonths = props.employmentDurationMonths;
    this.status = props.status;
    this.submittedAt = props.submittedAt ?? null;
    this.decidedAt = props.decidedAt ?? null;
    this.createdAt = props.createdAt ?? null;
    this.updatedAt = props.updatedAt ?? null;
  }

  isOwnedBy(appUsersId) {
    return Number(this.appUsersId) === Number(appUsersId);
  }

  /**
   * Penjagaan kepemilikan untuk NASABAH.
   *
   * Melempar NotFoundError, bukan ForbiddenError: 403 akan memberi tahu bahwa
   * pengajuan dengan id itu ada, sehingga id berurutan bisa ditelusuri untuk
   * memetakan berapa banyak pengajuan yang masuk.
   */
  assertVisibleTo(user) {
    if (user.canSeeAllApplications()) return;
    if (!this.isOwnedBy(user.appUsersId)) {
      throw new NotFoundError('Pengajuan tidak ditemukan.');
    }
  }

  canTransitionTo(status) {
    return statusMachine.canTransition(this.status, status);
  }

  assertTransitionTo(status) {
    statusMachine.assertTransition(this.status, status);
  }

  isFinal() {
    return statusMachine.isFinal(this.status);
  }

  /** Usia pemohon pada tanggal tertentu, dalam tahun penuh. */
  ageYearsAt(reference = new Date()) {
    return Application.ageYears(this.birthDate, reference);
  }

  static ageYears(birthDate, reference = new Date()) {
    const birth = birthDate instanceof Date ? birthDate : new Date(birthDate);
    let age = reference.getUTCFullYear() - birth.getUTCFullYear();
    const monthDiff = reference.getUTCMonth() - birth.getUTCMonth();
    const dayDiff = reference.getUTCDate() - birth.getUTCDate();
    if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) age -= 1;
    return age;
  }

  toJSON() {
    return { ...this };
  }
}

module.exports = Application;
