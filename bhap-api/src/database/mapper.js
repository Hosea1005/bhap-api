import { oracledb } from './connection.js';

/**
 * Penerjemah antara bentuk baris Oracle dan bentuk objek JavaScript.
 *
 * Oracle mengembalikan nama kolom sebagai HURUF BESAR: SELECT application_number
 * menghasilkan key APPLICATION_NUMBER. Dua pilihan untuk menanganinya: menulis
 * alias di setiap query, atau menerjemahkan sekali di satu tempat. Yang pertama
 * membuat nama field di JSON bergantung pada ketelitian penulis query, dan satu
 * alias yang lupa diketik baru ketahuan di sisi klien.
 */

/** APPLICATION_NUMBER -> applicationNumber */
function toCamelKey(key) {
  return key.toLowerCase().replace(/_([a-z0-9])/g, (_, char) => char.toUpperCase());
}

/** applicationNumber -> application_number */
function toSnakeKey(key) {
  return key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`);
}

function toCamel(row) {
  if (row === null || row === undefined) return row;
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    out[toCamelKey(key)] = normalizeValue(value);
  }
  return out;
}

function toCamelAll(rows) {
  return (rows ?? []).map(toCamel);
}

/**
 * Penyesuaian tipe Oracle ke JSON.
 *
 * TIMESTAMP kembali sebagai Date dan dikirim sebagai ISO-8601. Kolom DATE murni
 * -- hanya birth_date di schema ini -- ditangani terpisah oleh toDateOnly,
 * karena mengirimnya sebagai timestamp membuat pergeseran zona waktu bisa
 * menggeser tanggal lahir satu hari.
 */
function normalizeValue(value) {
  if (value instanceof Date) return value.toISOString();
  return value;
}

/** NUMBER(1) 0/1 di database, boolean di JSON. */
function toBoolean(value) {
  if (value === null || value === undefined) return null;
  return Number(value) === 1;
}

function fromBoolean(value) {
  if (value === null || value === undefined) return null;
  return value ? 1 : 0;
}

/** Date atau ISO string -> 'YYYY-MM-DD', dibaca dalam UTC. */
function toDateOnly(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10);
}

/** CLOB berisi JSON. fetchAsString sudah membuatnya kembali sebagai string. */
function parseJsonColumn(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    // Isi yang tidak bisa diurai dikembalikan apa adanya, bukan dilempar:
    // satu baris rusak tidak boleh menggagalkan seluruh daftar.
    return fallback;
  }
}

/**
 * Potongan OFFSET ... FETCH NEXT milik Oracle 12c ke atas.
 *
 * Bukan ROWNUM: ROWNUM dinilai sebelum ORDER BY, sehingga paginasi dengannya
 * mengembalikan baris yang salah begitu urutannya bukan urutan sisipan.
 */
function paginationClause() {
  return 'OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY';
}

function paginationBinds({ page, pageSize }) {
  return { offset: (page - 1) * pageSize, limit: pageSize };
}

/**
 * Bind OUT untuk `RETURNING <kolom> INTO :id`.
 *
 * Kolom identity dibangkitkan database, jadi id baru hanya bisa diketahui
 * lewat RETURNING. Alternatifnya -- SELECT setelah INSERT -- bisa mengambil
 * baris milik request lain yang berjalan bersamaan.
 */
function outNumber() {
  return { dir: oracledb.BIND_OUT, type: oracledb.NUMBER };
}

/*
 * Bind yang boleh null untuk PATCH (COALESCE(:x, kolom)). Tipenya wajib disebut:
 * null tanpa tipe dikirim sebagai teks, lalu Oracle menolak dengan ORA-00932
 * kalau kolomnya NUMBER atau CLOB.
 */
function inNumber(value) {
  return { val: value ?? null, type: oracledb.NUMBER };
}

function inClob(value) {
  return { val: value ?? null, type: oracledb.CLOB };
}

export {
  outNumber,
  inNumber,
  inClob,
  toCamelKey,
  toSnakeKey,
  toCamel,
  toCamelAll,
  toBoolean,
  fromBoolean,
  toDateOnly,
  parseJsonColumn,
  paginationClause,
  paginationBinds,
};
