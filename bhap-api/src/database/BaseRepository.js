import { getSequelize, QueryTypes } from './connection.js';
import { translateOracleError } from './oracleErrors.js';

/**
 * Dasar seluruh repository: tiga tugas.
 *
 * 1. Menyatukan jalur "di dalam transaksi" dan "di luar transaksi". Setiap
 *    metode tulis menerima `tx` opsional dari UnitOfWork. Ada tx -> query model
 *    maupun SQL memakai transaksinya dan TIDAK commit (UnitOfWork yang commit).
 *    Tidak ada tx -> Sequelize meminjam koneksi dari pool dan commit sendiri.
 *    Satu repository yang lupa meneruskan tx akan menyimpan sebagian pekerjaan
 *    di luar transaksi -- karena itu opsi transaksi selalu lewat options(tx).
 *
 * 2. Menerjemahkan error Oracle (juga yang dibungkus Sequelize) menjadi error
 *    domain, di satu tempat. Kode ORA-00001 tidak boleh sampai ke klien: itu
 *    membocorkan nama constraint dan struktur tabel.
 *
 * 3. Menjalankan SQL mentah lewat Sequelize untuk query yang tidak bisa
 *    dinyatakan dengan model (agregat dashboard). Bind ditulis :nama dan
 *    diteruskan apa adanya ke node-oracledb.
 */
class BaseRepository {
  /** Opsi Sequelize untuk `tx` dari UnitOfWork (atau tanpa transaksi). */
  static options(tx) {
    return { transaction: tx?.transaction ?? null };
  }

  /**
   * Menjalankan query model; error database diterjemahkan.
   * @template T
   * @param {() => Promise<T>} work
   * @returns {Promise<T>}
   */
  async run(work) {
    try {
      return await work();
    } catch (error) {
      throw translateOracleError(error);
    }
  }

  /** SELECT mentah. Baris berkunci HURUF BESAR (OUT_FORMAT_OBJECT). */
  async read(sql, binds = {}, tx) {
    return this.run(async () => {
      const rows = await getSequelize().query(sql, {
        type: QueryTypes.SELECT,
        bind: binds,
        ...BaseRepository.options(tx),
      });
      return { rows };
    });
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

export default BaseRepository;
