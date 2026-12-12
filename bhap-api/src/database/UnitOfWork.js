import { getSequelize } from './connection.js';

/**
 * Satu transaksi database untuk satu proses bisnis.
 *
 * Polanya sama dengan 06-transaksi.sql Skenario A: beberapa tabel berubah
 * bersama, berhasil semua atau batal semua. `work` menerima objek `tx`:
 *
 *   tx.transaction -- transaksi Sequelize; repository meneruskannya ke setiap
 *                     query model lewat BaseRepository.options(tx).
 *   tx.connection  -- koneksi node-oracledb milik transaksi yang sama, untuk
 *                     SQL yang butuh opsi driver (outbox: FOR UPDATE SKIP
 *                     LOCKED dengan maxRows).
 *
 * Transaksi terkelola Sequelize: COMMIT bila `work` selesai, ROLLBACK bila
 * melempar, lalu error aslinya diteruskan. Di dalam transaksi Sequelize tidak
 * pernah autoCommit, jadi tidak ada perintah yang tersimpan sebagian.
 */
class UnitOfWork {
  /**
   * @template T
   * @param {(tx: {transaction: import('sequelize').Transaction,
   *               connection: import('oracledb').Connection}) => Promise<T>} work
   * @returns {Promise<T>}
   */
  async run(work) {
    return getSequelize().transaction((transaction) =>
      work({ transaction, connection: transaction.connection })
    );
  }
}

export default UnitOfWork;
