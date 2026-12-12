#!/usr/bin/env node
/**
 * Migrasi enkripsi kolom data nasabah milik bhap-api (lihat src/database/FieldCipher.js).
 *
 * Untuk setiap kolom di PII_COLUMNS:
 *   - kolom NUMBER/DATE diganti menjadi VARCHAR2(1000): tambah kolom sementara,
 *     isi dengan nilai terenkripsi, hapus kolom lama, ganti nama, pasang lagi
 *     NOT NULL bila perlu;
 *   - kolom VARCHAR2 diperlebar ke 1000 (ciphertext lebih panjang dari aslinya)
 *     lalu nilai yang masih plaintext dienkripsi di tempat;
 *   - CHECK constraint buatan user pada kolom itu dihapus (mis. monthly_income > 0,
 *     marital_status IN (...)): database tidak bisa memeriksa ciphertext.
 *     Validasi yang sama tetap ada di validator API (zod).
 *
 * Aman dijalankan berkali-kali dan bisa dilanjutkan bila terhenti di tengah.
 * Jalankan SETELAH skrip sql/*.sql (termasuk seed), dengan bhap-api berhenti:
 *
 *   npm run db:encrypt-pii
 *
 * Memakai DB_* dan FIELD_ENCRYPTION_KEY dari .env. Tidak pernah mencetak nilai data.
 * Kolom gry_app_users.phone milik service auth dan dienkripsi oleh auth sendiri.
 */
import env from '../src/config/env.js';
import { initDatabase, withConnection, closeDatabase, oracledb } from '../src/database/connection.js';
import FieldCipher from '../src/database/FieldCipher.js';

const WIDTH = 1000;

const PII_COLUMNS = [
  // Hasil ekstraksi KTP/NPWP.
  ...[
    'nik', 'ktp_name', 'place_of_birth', 'gender', 'blood_type', 'address', 'rt_rw',
    'village', 'district', 'religion', 'marital_status', 'occupation', 'nationality',
    'ktp_valid_until', 'npwp_number', 'npwp_name',
  ].map((column) => ({ table: 'GRY_APPLICANT_IDENTITIES', column, kind: 'text' })),
  { table: 'GRY_APPLICANT_IDENTITIES', column: 'birth_date', kind: 'date' },

  // Data pemohon di pengajuan.
  { table: 'GRY_APPLICATIONS', column: 'monthly_income', kind: 'number', notNull: true },
  { table: 'GRY_APPLICATIONS', column: 'existing_installment', kind: 'number', notNull: true },
  { table: 'GRY_APPLICATIONS', column: 'birth_date', kind: 'date', notNull: true },
  { table: 'GRY_APPLICATIONS', column: 'marital_status', kind: 'text' },
  { table: 'GRY_APPLICATIONS', column: 'address', kind: 'text' },
  { table: 'GRY_APPLICATIONS', column: 'company_name', kind: 'text' },
  { table: 'GRY_APPLICATIONS', column: 'position', kind: 'text' },

  // Simulasi tersimpan milik nasabah.
  { table: 'GRY_SIMULATIONS', column: 'monthly_income', kind: 'number' },
  { table: 'GRY_SIMULATIONS', column: 'existing_installment', kind: 'number' },
];

const cipher = new FieldCipher(env.security.fieldEncryptionKey);

/** Nilai mentah dari Oracle -> string plaintext yang dienkripsi. */
function toPlain(value, kind) {
  if (value === null || value === undefined) return null;
  if (kind === 'date') {
    // fetchTypeHandler di connection.js membaca DATE sebagai jam dinding UTC.
    return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  }
  return String(value);
}

async function columnInfo(conn, table, column) {
  const result = await conn.execute(
    `SELECT data_type, data_length, nullable FROM user_tab_columns
      WHERE table_name = :t AND column_name = :c`,
    { t: table, c: column.toUpperCase() },
    { outFormat: oracledb.OUT_FORMAT_OBJECT }
  );
  return result.rows[0] ?? null;
}

async function dropCheckConstraints(conn, table, column) {
  const result = await conn.execute(
    `SELECT c.constraint_name FROM user_constraints c
       JOIN user_cons_columns cc ON cc.constraint_name = c.constraint_name AND cc.table_name = c.table_name
      WHERE c.table_name = :t AND cc.column_name = :c
        AND c.constraint_type = 'C' AND c.generated = 'USER NAME'`,
    { t: table, c: column.toUpperCase() },
    { outFormat: oracledb.OUT_FORMAT_OBJECT }
  );
  for (const { CONSTRAINT_NAME: name } of result.rows) {
    await conn.execute(`ALTER TABLE ${table} DROP CONSTRAINT ${name}`);
    console.log(`  - constraint ${name} dihapus`);
  }
}

/** Mengenkripsi baris yang belum terenkripsi dari kolom `source` ke kolom `target`. */
async function backfill(conn, table, source, target, kind) {
  const pending = await conn.execute(
    `SELECT ROWIDTOCHAR(ROWID) AS rid, ${source} AS val FROM ${table}
      WHERE ${source} IS NOT NULL
        AND ${source === target ? `${target} NOT LIKE 'enc:v1:%'` : `${target} IS NULL`}`,
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT }
  );
  if (pending.rows.length === 0) return 0;
  await conn.executeMany(
    `UPDATE ${table} SET ${target} = :val WHERE ROWID = CHARTOROWID(:rid)`,
    pending.rows.map((row) => ({ rid: row.RID, val: cipher.encrypt(toPlain(row.VAL, kind)) })),
    { bindDefs: { rid: { type: oracledb.STRING, maxSize: 30 }, val: { type: oracledb.STRING, maxSize: WIDTH } } }
  );
  await conn.commit();
  return pending.rows.length;
}

async function migrate(conn, { table, column, kind, notNull }) {
  const label = `${table.toLowerCase()}.${column}`;
  const temp = `${column}_enc`;
  let info = await columnInfo(conn, table, column);
  const tempInfo = await columnInfo(conn, table, temp);

  // Terhenti setelah DROP kolom lama: tinggal mengganti nama kolom sementara.
  if (!info && tempInfo) {
    await conn.execute(`ALTER TABLE ${table} RENAME COLUMN ${temp} TO ${column}`);
    if (notNull) await conn.execute(`ALTER TABLE ${table} MODIFY (${column} NOT NULL)`);
    info = await columnInfo(conn, table, column);
  }
  if (!info) {
    console.log(`${label}: kolom tidak ada, dilewati`);
    return;
  }

  await dropCheckConstraints(conn, table, column);

  if (info.DATA_TYPE !== 'VARCHAR2') {
    if (!tempInfo) await conn.execute(`ALTER TABLE ${table} ADD (${temp} VARCHAR2(${WIDTH}))`);
    const count = await backfill(conn, table, column, temp, kind);
    await conn.execute(`ALTER TABLE ${table} DROP COLUMN ${column}`);
    await conn.execute(`ALTER TABLE ${table} RENAME COLUMN ${temp} TO ${column}`);
    if (notNull) await conn.execute(`ALTER TABLE ${table} MODIFY (${column} NOT NULL)`);
    console.log(`${label}: ${info.DATA_TYPE} -> VARCHAR2(${WIDTH}) terenkripsi, ${count} baris`);
    return;
  }

  if (info.DATA_LENGTH < WIDTH) {
    await conn.execute(`ALTER TABLE ${table} MODIFY (${column} VARCHAR2(${WIDTH}))`);
  }
  const count = await backfill(conn, table, column, column, kind);
  console.log(`${label}: ${count} baris dienkripsi`);
}

/**
 * Payload outbox lama menyalin nama dan email pemohon apa adanya. Sekarang
 * gry_app_users terenkripsi sehingga event baru otomatis berisi ciphertext;
 * event lama ikut dienkripsi di sini. Relay mendekripsinya saat publish.
 */
async function encryptOutboxPayloads(conn) {
  const rows = await conn.execute(
    `SELECT outbox_events_id AS id, payload FROM gry_outbox_events`,
    {},
    { outFormat: oracledb.OUT_FORMAT_OBJECT, fetchInfo: { PAYLOAD: { type: oracledb.STRING } } }
  );
  let changed = 0;
  for (const row of rows.rows) {
    const payload = JSON.parse(row.PAYLOAD);
    let dirty = false;
    for (const target of [payload, payload.applicant].filter(Boolean)) {
      for (const field of ['name', 'email']) {
        if (typeof target[field] === 'string' && !FieldCipher.isEncrypted(target[field])) {
          target[field] = cipher.encrypt(target[field]);
          dirty = true;
        }
      }
    }
    if (!dirty) continue;
    await conn.execute(
      `UPDATE gry_outbox_events SET payload = :payload WHERE outbox_events_id = :id`,
      { id: row.ID, payload: { val: JSON.stringify(payload), type: oracledb.CLOB } }
    );
    changed++;
  }
  await conn.commit();
  console.log(`gry_outbox_events.payload: ${changed} event lama dienkripsi (nama/email)`);
}

async function main() {
  await initDatabase({ ...env.database, poolMin: 0, poolMax: 1 });
  try {
    // DDL (ALTER TABLE) butuh koneksi mentah: dipinjam dari pool Sequelize.
    await withConnection(async (conn) => {
      for (const spec of PII_COLUMNS) await migrate(conn, spec);
      await encryptOutboxPayloads(conn);
    });
    console.log('Selesai.');
  } finally {
    await closeDatabase();
  }
}

main().catch((error) => {
  console.error('Migrasi enkripsi gagal:', error.message);
  process.exitCode = 1;
});
