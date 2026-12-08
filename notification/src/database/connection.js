import oracledb from 'oracledb';

// Thin mode (bawaan node-oracledb 6), sama dengan bhap-api.
oracledb.fetchAsString = [oracledb.CLOB];
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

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
