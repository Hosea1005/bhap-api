'use strict';

const { abstractMethod } = require('../../domain/shared/abstractMethod');

/**
 * Unit of Work: satu transaksi database yang membungkus beberapa penulisan.
 *
 * Dipakai di tempat satu request mengubah beberapa tabel sekaligus -- membuat
 * pengajuan (applications + status_history) dan memutus pengajuan
 * (applications + approvals + status_history). Pola ini sudah dibuktikan di
 * 06-transaksi.sql Skenario A.
 */
class UnitOfWork {
  /**
   * Menjalankan `work(tx)` di dalam satu transaksi. COMMIT bila selesai tanpa
   * error, ROLLBACK bila melempar.
   * @param {(tx: any) => Promise<any>} work
   */
  async run(work) {
    abstractMethod('UnitOfWork', 'run');
  }
}

module.exports = UnitOfWork;
