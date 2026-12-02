'use strict';

const { query } = require('./connection');
const { translateOracleError } = require('./oracleErrors');

/**
 * Dasar seluruh repository Oracle.
 *
 * Dua tugasnya:
 *
 * 1. Menyatukan jalur "di dalam transaksi" dan "di luar transaksi". Setiap
 *    metode tulis menerima `tx` opsional. Ada tx -> pakai koneksinya, jangan
 *    commit (UnitOfWork yang commit). Tidak ada tx -> pinjam dari pool dan
 *    commit sendiri. Tanpa penyatuan ini, setiap repository akan menulis
 *    percabangan yang sama, dan satu yang lupa akan memakai autoCommit di
 *    tengah transaksi -- menyimpan sebagian pekerjaan yang seharusnya batal.
 *
 * 2. Menerjemahkan error Oracle menjadi error domain, di satu tempat. Kode
 *    ORA-00001 tidak boleh sampai ke klien: itu membocorkan nama constraint
 *    dan struktur tabel.
 */
class BaseRepository {
  async read(sql, binds = {}, tx) {
    return this.#run(sql, binds, tx, false);
  }

  async write(sql, binds = {}, tx) {
    return this.#run(sql, binds, tx, true);
  }

  async #run(sql, binds, tx, isWrite) {
    try {
      if (tx?.connection) {
        // autoCommit false: UnitOfWork yang memutuskan commit atau rollback.
        return await tx.connection.execute(sql, binds, { autoCommit: false });
      }
      return await query(sql, binds, { autoCommit: isWrite });
    } catch (error) {
      throw translateOracleError(error);
    }
  }

  /** Baris pertama, sudah dipetakan, atau null. */
  static first(result, map) {
    const row = result.rows?.[0];
    return row ? map(row) : null;
  }

  static all(result, map) {
    return (result.rows ?? []).map(map);
  }
}

module.exports = BaseRepository;
