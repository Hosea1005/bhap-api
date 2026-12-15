import { Sequelize, Op } from 'sequelize';

/**
 * Potongan SQL Oracle yang dipakai berulang di repository (model Sequelize).
 *
 * Semua waktu "sekarang" memakai jam database (SYSTIMESTAMP), bukan jam server
 * aplikasi, dan tanggal dikirim sebagai teks: objek Date dari Node ditulis
 * driver dengan zona lokal proses (lihat connection.js).
 */

/** SYSTIMESTAMP database, untuk kolom updated_at/decided_at/... */
const now = () => Sequelize.literal('SYSTIMESTAMP');

/**
 * Ekspresi SQL tetap (tanpa input pengguna) sebagai nilai kolom atau atribut,
 * mis. literal('COALESCE(READ_AT, SYSTIMESTAMP)'). Nilai dari klien TIDAK
 * boleh masuk ke sini; kirim lewat atribut model atau bind.
 */
const literal = (sql) => Sequelize.literal(sql);

/** 'YYYY-MM-DD' -> DATE Oracle; null tetap null. */
function toDate(value) {
  if (value === null || value === undefined) return null;
  return Sequelize.fn('TO_DATE', String(value), 'YYYY-MM-DD');
}

/** Waktu (Date/ISO) -> TIMESTAMP Oracle dalam UTC, untuk dibandingkan dengan kolom TIMESTAMP. */
function toTimestampUtc(value) {
  const iso = new Date(value).toISOString(); // 2026-12-12T01:02:03.456Z
  return Sequelize.fn('TO_TIMESTAMP', iso, 'YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"');
}

/** Subquery skalar sebagai atribut: [literal('(SELECT ...)'), 'alias']. */
const subquery = (sql, alias) => [Sequelize.literal(`(${sql})`), alias];

/**
 * Kolom mengandung teks, tanpa peduli huruf besar-kecil.
 *
 * INSTR, bukan LIKE '%..%': karakter % dan _ dari klien dicari sebagai huruf
 * apa adanya tanpa perlu ESCAPE (yang tidak bisa ditulis lewat operator
 * Sequelize). Hasilnya sama dengan LIKE ber-ESCAPE sebelumnya.
 *
 * @param {string} column nama kolom berkualifikasi, mis. 'Property.NAME'
 * @param {string} text
 */
function containsText(column, text) {
  return Sequelize.where(
    Sequelize.fn('INSTR', Sequelize.fn('UPPER', Sequelize.col(column)), String(text).toUpperCase()),
    Op.gt,
    0
  );
}

/** Kolom sama dengan teks, tanpa peduli huruf besar-kecil. */
function equalsIgnoreCase(column, text) {
  return Sequelize.where(Sequelize.fn('UPPER', Sequelize.col(column)), String(text).toUpperCase());
}

/** Kolom sama dengan salah satu teks, tanpa peduli huruf besar-kecil (UPPER(kolom) IN (...)). */
function inIgnoreCase(column, texts) {
  return Sequelize.where(Sequelize.fn('UPPER', Sequelize.col(column)), {
    [Op.in]: texts.map((text) => String(text).toUpperCase()),
  });
}

/** UPPER(TRIM(kolom)) = UPPER(TRIM(teks)): spasi di ujung dan huruf diabaikan. */
function equalsTrimIgnoreCase(column, text) {
  return Sequelize.where(
    Sequelize.fn('UPPER', Sequelize.fn('TRIM', Sequelize.col(column))),
    Sequelize.fn('UPPER', Sequelize.fn('TRIM', String(text)))
  );
}

export {
  Op,
  now,
  literal,
  toDate,
  toTimestampUtc,
  subquery,
  containsText,
  equalsIgnoreCase,
  inIgnoreCase,
  equalsTrimIgnoreCase,
};
