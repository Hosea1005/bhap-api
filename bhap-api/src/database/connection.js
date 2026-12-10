import oracledb from 'oracledb';

/**
 * Pool node-oracledb dalam Thin mode.
 *
 * Thin mode adalah bawaan sejak node-oracledb 6.0: modul JavaScript murni yang
 * menyambung langsung ke database, tanpa Oracle Instant Client. Syaratnya
 * Oracle Database 12.1 atau lebih baru, jadi 23ai aman.
 *
 * Dua penyetelan di bawah dipasang satu kali di sini, dan keduanya adalah
 * kesalahan yang mahal kalau terlewat:
 *
 *   fetchAsString CLOB -- tanpa ini, kolom CLOB kembali sebagai objek Lob yang
 *   harus dibaca sebagai stream. Yang terjadi kalau lupa: JSON response berisi
 *   {} tanpa satu pun pesan error. Ada dua kolom CLOB di schema ini,
 *   gry_properties.description dan gry_scores.breakdown_json.
 *
 *   OUT_FORMAT_OBJECT -- hasil query kembali sebagai objek, bukan array. Nama
 *   kolomnya tetap HURUF BESAR; yang mengubahnya menjadi camelCase adalah
 *   mapper.js, dipanggil di repository, bukan alias yang diketik ulang di tiap
 *   query.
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
 *   2. Sesi diset ke UTC, supaya perbandingan kolom TIMESTAMP dengan
 *      SYSTIMESTAMP (kedaluwarsa, lease outbox, jendela 7 hari) tidak bergeser.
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

/** Dipanggil node-oracledb sekali untuk setiap sesi baru di pool. */
function initSession(connection, requestedTag, callback) {
  connection.execute(UTC_SESSION_SQL).then(() => callback(), callback);
}

const POOL_ALIAS = 'bhap';

let pool = null;

/** @param {import('../config/env.js')['database']} config */
async function createPool(config) {
  if (pool) return pool;

  pool = await oracledb.createPool({
    poolAlias: POOL_ALIAS,
    user: config.user,
    password: config.password,
    connectString: config.connectString,
    poolMin: config.poolMin,
    poolMax: config.poolMax,
    poolIncrement: config.poolIncrement,
    poolTimeout: config.poolTimeout,
    sessionCallback: initSession,
  });

  return pool;
}

function getPool() {
  if (!pool) {
    throw new Error('Pool Oracle belum dibuat. Panggil createPool() saat aplikasi start.');
  }
  return pool;
}

/**
 * Menjalankan satu query dengan koneksi pinjaman, lalu mengembalikannya.
 *
 * Koneksi ditutup di blok finally. Satu koneksi yang lupa ditutup akan
 * menghabiskan pool setelah sekitar poolMax request, dan seluruh API menggantung
 * tanpa pesan error -- gejalanya terlihat seperti database mati, padahal bukan.
 */
async function query(sql, binds = {}, options = {}) {
  const connection = await getPool().getConnection();
  try {
    return await connection.execute(sql, binds, { autoCommit: false, ...options });
  } finally {
    await connection.close();
  }
}

/** Query yang langsung di-commit. Untuk penulisan tunggal di luar transaksi. */
async function execute(sql, binds = {}, options = {}) {
  return query(sql, binds, { autoCommit: true, ...options });
}

async function closePool() {
  if (!pool) return;
  // drainTime 10 detik: request yang sedang berjalan diberi waktu selesai
  // sebelum koneksinya diputus.
  await pool.close(10);
  pool = null;
}

export {
  oracledb,
  POOL_ALIAS,
  createPool,
  getPool,
  query,
  execute,
  closePool,
};
