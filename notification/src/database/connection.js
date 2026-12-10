import oracledb from 'oracledb';

// Thin mode (bawaan node-oracledb 6), sama dengan bhap-api.
oracledb.fetchAsString = [oracledb.CLOB];
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

// Zona waktu: sama dengan bhap-api (lihat bhap-api/src/database/connection.js).
// Kolom DATE/TIMESTAMP menyimpan jam UTC. Sesi UTC menjaga perbandingan
// locked_until < SYSTIMESTAMP (lease pengiriman) tidak bergeser 7 jam, dan
// pembacaan dikoreksi karena driver Thin memakai zona lokal proses Node.
function wallClockAsUtc(value) {
  if (!(value instanceof Date)) return value;
  return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate(),
    value.getHours(), value.getMinutes(), value.getSeconds(), value.getMilliseconds()));
}

oracledb.fetchTypeHandler = (metadata) => {
  if (metadata.dbType === oracledb.DB_TYPE_DATE || metadata.dbType === oracledb.DB_TYPE_TIMESTAMP) {
    return { converter: wallClockAsUtc };
  }
  return undefined;
};

function initSession(connection, requestedTag, callback) {
  connection.execute("ALTER SESSION SET TIME_ZONE = '+00:00'").then(() => callback(), callback);
}

let pool = null;

async function createPool(config) {
  if (pool) return pool;
  pool = await oracledb.createPool({
    poolAlias: 'notification',
    user: config.user,
    password: config.password,
    connectString: config.connectString,
    poolMin: config.poolMin,
    poolMax: config.poolMax,
    sessionCallback: initSession,
  });
  return pool;
}

/** Satu pernyataan, langsung di-commit. Koneksi selalu dikembalikan ke pool. */
async function execute(sql, binds = {}) {
  if (!pool) throw new Error('Pool Oracle belum dibuat.');
  const connection = await pool.getConnection();
  try {
    return await connection.execute(sql, binds, { autoCommit: true });
  } finally {
    await connection.close();
  }
}

async function ping() {
  await execute('SELECT 1 FROM dual');
}

async function closePool() {
  if (!pool) return;
  await pool.close(10);
  pool = null;
}

export { createPool, execute, ping, closePool };
