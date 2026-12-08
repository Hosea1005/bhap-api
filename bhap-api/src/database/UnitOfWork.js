import { getPool } from './connection.js';
import logger from '../utils/logger.js';

/**
 * Satu transaksi Oracle untuk satu proses bisnis.
 *
 * Polanya sama dengan 06-transaksi.sql Skenario A: beberapa tabel berubah
 * bersama, berhasil semua atau batal semua. Yang dilewatkan ke `work` adalah
 * objek `tx` berisi koneksi; repository yang menerimanya memakai koneksi itu
 * alih-alih meminjam sendiri dari pool, sehingga seluruh perintah berada di
 * transaksi yang sama.
 *
 * autoCommit SELALU false di sini. Satu repository yang diam-diam memakai
 * autoCommit true di tengah transaksi akan menyimpan sebagian pekerjaan, dan
 * ROLLBACK berikutnya tidak lagi bisa membatalkannya -- justru keadaan yang
 * hendak dicegah oleh transaksi.
 */
class UnitOfWork {
  /**
   * Menjalankan `work(tx)` di dalam satu transaksi. COMMIT bila selesai tanpa
   * error, ROLLBACK bila melempar.
   * @param {(tx: any) => Promise<any>} work
   */
  async run(work) {
    const connection = await getPool().getConnection();
    const tx = { connection };

    try {
      const result = await work(tx);
      await connection.commit();
      return result;
    } catch (error) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        // Kegagalan rollback tidak boleh menutupi error aslinya, yang hampir
        // selalu lebih informatif. Dicatat, lalu error asli yang dilempar.
        logger.error({ err: rollbackError }, 'unit-of-work rollback gagal');
      }
      throw error;
    } finally {
      await connection.close();
    }
  }
}

export default UnitOfWork;
