'use strict';

const { UnitOfWork } = require('../../../application/ports');
const { getPool } = require('./connection');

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
class OracleUnitOfWork extends UnitOfWork {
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
        console.error('[unit-of-work] rollback gagal:', rollbackError);
      }
      throw error;
    } finally {
      await connection.close();
    }
  }
}

module.exports = OracleUnitOfWork;
