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
 * Baris hasil model Sequelize (raw: true): kuncinya sudah nama atribut
 * camelCase, jadi hanya nilainya yang disesuaikan. Kunci bertitik dari include
 * ('developer.name') diubah menjadi objek bersarang oleh opsi nest: true.
 */
function plain(row) {
  if (row === null || row === undefined) return row;
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value !== null && typeof value === 'object' && !(value instanceof Date)
      ? plain(value)
      : normalizeValue(value);
  }
  return out;
}

/** {page, pageSize} -> opsi offset/limit Sequelize (OFFSET ... FETCH NEXT). */
function pageOptions({ page, pageSize }) {
  return { offset: (page - 1) * pageSize, limit: pageSize };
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

export {
  toCamelKey,
  toCamel,
  plain,
  pageOptions,
  toBoolean,
  fromBoolean,
  toDateOnly,
  parseJsonColumn,
};
