import oracledb from 'oracledb';
import { Sequelize } from 'sequelize';

import Notification from './models/Notification.js';

/**
 * Koneksi database: Sequelize (dialect oracle) di atas node-oracledb Thin,
 * sama dengan bhap-api (lihat bhap-api/src/database/connection.js).
 *
 * Penyetelan global di bawah dipasang pada modul oracledb yang SAMA dengan yang
 * dipakai Sequelize (dialectModule).
 */
oracledb.fetchAsString = [oracledb.CLOB];
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

// Zona waktu: kolom DATE/TIMESTAMP menyimpan jam UTC. Sesi UTC (afterConnect)
// menjaga perbandingan locked_until < SYSTIMESTAMP (lease pengiriman) tidak
// bergeser 7 jam, dan pembacaan dikoreksi karena driver Thin memakai zona
// lokal proses Node.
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

let sequelize = null;

async function initDatabase(config) {
  if (sequelize) return sequelize;
  const instance = new Sequelize({
    dialect: 'oracle',
    dialectModule: oracledb,
    username: config.user,
    password: config.password,
    dialectOptions: { connectString: config.connectString },
    pool: { max: config.poolMax, min: config.poolMin, idle: 60_000, acquire: 30_000 },
    logging: false,
    hooks: {
      afterConnect: async (connection) => {
        await connection.execute("ALTER SESSION SET TIME_ZONE = '+00:00'");
      },
    },
  });
  Notification.initModel(instance);
  await instance.authenticate();
  sequelize = instance;
  return sequelize;
}

/** Cek koneksi untuk /health. */
async function ping() {
  if (!sequelize) throw new Error('Database belum diinisialisasi.');
  await sequelize.query('SELECT 1 FROM dual');
}

async function closeDatabase() {
  if (!sequelize) return;
  const instance = sequelize;
  sequelize = null;
  await instance.close();
}

export { initDatabase, ping, closeDatabase };
