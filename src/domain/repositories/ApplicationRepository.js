'use strict';

const { abstractMethod } = require('../shared/abstractMethod');

class ApplicationRepository {
  async findById(id, tx) { abstractMethod('ApplicationRepository', 'findById'); }
  async findDetailById(id) { abstractMethod('ApplicationRepository', 'findDetailById'); }
  async search(filter, page) { abstractMethod('ApplicationRepository', 'search'); }
  async nextApplicationNumber(tx) { abstractMethod('ApplicationRepository', 'nextApplicationNumber'); }
  async create(data, tx) { abstractMethod('ApplicationRepository', 'create'); }
  /**
   * UPDATE bersyarat: hanya berpindah bila status saat ini masih `expectedFrom`.
   * Mengembalikan jumlah baris terpengaruh. Nol berarti ada yang mendahului,
   * dan pemanggil wajib membatalkan transaksi -- bukan melanjutkan ke langkah
   * berikutnya.
   */
  async transitionStatus(id, expectedFrom, to, decidedAt, tx) {
    abstractMethod('ApplicationRepository', 'transitionStatus');
  }
}

module.exports = ApplicationRepository;
