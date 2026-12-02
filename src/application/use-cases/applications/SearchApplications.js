'use strict';

class SearchApplications {
  /**
   * @param {{
   *   applications: import('../../../domain/repositories').ApplicationRepository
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

module.exports = SearchApplications;
