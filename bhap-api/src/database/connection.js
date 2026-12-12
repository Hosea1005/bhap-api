import oracledb from 'oracledb';
import { Sequelize, QueryTypes } from 'sequelize';

import { initModels } from './models/index.js';

/**
 * Koneksi database: Sequelize (dialect oracle) di atas node-oracledb Thin.
 *
 * Sequelize memegang pool, transaksi, dan model (models/). Thin mode adalah
 * bawaan node-oracledb 6: modul JavaScript murni tanpa Oracle Instant Client,
 * syaratnya Oracle Database 12.1 ke atas.
 *
 * Penyetelan global di bawah dipasang pada modul oracledb yang SAMA dengan yang
 * dipakai Sequelize (dialectModule), jadi berlaku untuk query model maupun SQL
 * mentah:
 *
 *   fetchAsString CLOB -- tanpa ini, kolom CLOB kembali sebagai objek Lob yang
 *   harus dibaca sebagai stream, dan JSON response berisi {} tanpa error.
 *
 *   OUT_FORMAT_OBJECT -- hasil SQL mentah kembali sebagai objek dengan nama
 *   kolom HURUF BESAR; mapper.js yang mengubahnya ke camelCase.
 */

oracledb.fetchAsString = [oracledb.CLOB];
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

/*
 * Zona waktu. Semua kolom DATE/TIMESTAMP (tanpa zona) menyimpan jam UTC:
 * server Oracle berjalan di UTC sehingga SYSTIMESTAMP dan DEFAULT SYSTIMESTAMP
 * menghasilkan jam UTC, dan service auth menulis Instant sebagai UTC
 * (hibernate.jdbc.time_zone). Dua hal menjaga konsistensinya di sini:
 *
 *   1. Driver Thin membaca DATE/TIMESTAMP dengan zona lokal proses Node
 *      (WIB di laptop dev) -- tanpa koreksi, semua waktu di JSON mundur 7 jam
 *      dan tanggal lahir mundur satu hari. Komponen jam dibaca ulang sebagai UTC.
 *   2. Sesi diset ke UTC (hook afterConnect), supaya perbandingan kolom
 *      TIMESTAMP dengan SYSTIMESTAMP (kedaluwarsa, lease outbox, jendela 7 hari)
 *      tidak bergeser.
 *
 * Akibat (1): JANGAN mengirim objek Date sebagai nilai bind/kolom -- driver
 * menulisnya dengan zona lokal. Tanggal dikirim sebagai teks lewat TO_DATE /
 * TO_TIMESTAMP, dan "sekarang" memakai SYSTIMESTAMP database (lihat sql.js).
 */
function wallClockAsUtc(value) {
  if (!(value instanceof Date)) return value;
  return new Date(
    Date.UTC(
      value.getFullYear(),
      value.getMonth(),
      value.getDate(),
      value.getHours(),
      value.getMinutes(),
      value.getSeconds(),
      value.getMilliseconds()
    )
  );
}

oracledb.fetchTypeHandler = (metadata) => {
  if (metadata.dbType === oracledb.DB_TYPE_DATE || metadata.dbType === oracledb.DB_TYPE_TIMESTAMP) {
    return { converter: wallClockAsUtc };
  }
  return undefined;
};

const UTC_SESSION_SQL = "ALTER SESSION SET TIME_ZONE = '+00:00'";

let sequelize = null;

/**
 * Bug dialect oracle Sequelize 6: ORA-00001 diubah menjadi
 * `new UniqueConstraintError({ err })`, padahal konstruktornya membaca
 * `parent`. Error asli node-oracledb (errorNum 1, nama constraint) hilang dan
 * yang tersisa hanya "Validation error" -- oracleErrors.js tidak bisa lagi
 * menerjemahkannya menjadi 409 dengan pesan ramah, dan klien menerima 500.
 * Di sini error aslinya dipasang kembali ke .original/.parent.
 *
 * @param {Sequelize} instance
 */
function keepOracleErrorOnUniqueViolation(instance) {
  const proto = instance.dialect.Query.prototype;
  if (proto.formatError.keepsOracleError) return;
  const formatError = proto.formatError;
  proto.formatError = function formatErrorKeepingOriginal(err) {
    const formatted = formatError.call(this, err);
    if (formatted?.name === 'SequelizeUniqueConstraintError' && !formatted.original?.errorNum) {
      formatted.original = err;
      formatted.parent = err;
    }
    return formatted;
  };
  proto.formatError.keepsOracleError = true;
}

/**
 * Membuat instance Sequelize dan menginisialisasi model. Dipanggil sekali saat
 * aplikasi start (server.js) atau oleh skrip.
 *
 * @param {import('../config/env.js')['database']} config
 */
async function initDatabase(config) {
  if (sequelize) return sequelize;

  const instance = new Sequelize({
    dialect: 'oracle',
    dialectModule: oracledb,
    username: config.user,
    password: config.password,
    dialectOptions: { connectString: config.connectString },
    pool: {
      max: config.poolMax,
      min: config.poolMin,
      // poolTimeout (detik) = lama koneksi menganggur sebelum ditutup.
      idle: (config.poolTimeout ?? 60) * 1000,
      acquire: 30_000,
    },
    // SQL tidak dicatat: bind-nya bisa berisi data nasabah (walau terenkripsi).
    logging: false,
    hooks: {
      afterConnect: async (connection) => {
        await connection.execute(UTC_SESSION_SQL);
      },
    },
  });

  keepOracleErrorOnUniqueViolation(instance);
  initModels(instance);
  // Gagal cepat saat start kalau database tidak terjangkau atau kredensial
  // salah, bukan saat request pertama.
  await instance.authenticate();
  sequelize = instance;
  return sequelize;
}

function getSequelize() {
  if (!sequelize) {
    throw new Error('Database belum diinisialisasi. Panggil initDatabase() saat aplikasi start.');
  }
  return sequelize;
}

/**
 * Meminjam satu koneksi node-oracledb mentah dari pool Sequelize, untuk
 * pekerjaan yang tidak bisa lewat model (DDL di skrip migrasi). Koneksi selalu
 * dikembalikan ke pool, juga saat `work` melempar.
 *
 * @template T
 * @param {(connection: import('oracledb').Connection) => Promise<T>} work
 * @returns {Promise<T>}
 */
async function withConnection(work) {
  const manager = getSequelize().connectionManager;
  const connection = await manager.getConnection();
  try {
    return await work(connection);
  } finally {
    await manager.releaseConnection(connection);
  }
}

async function closeDatabase() {
  if (!sequelize) return;
  const instance = sequelize;
  sequelize = null;
  await instance.close();
}

export { oracledb, QueryTypes, keepOracleErrorOnUniqueViolation, initDatabase, getSequelize, withConnection, closeDatabase };
