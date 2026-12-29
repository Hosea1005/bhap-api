import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

import { Sequelize } from 'sequelize';

import {
  oracledb, initDatabase, getSequelize, withConnection, closeDatabase, keepOracleErrorOnUniqueViolation,
} from '../../src/database/connection.js';

const CONFIG = { user: 'u', password: 'p', connectString: 'localhost/XE', poolMin: 0, poolMax: 2 };

test('fetchTypeHandler: DATE/TIMESTAMP dibaca sebagai jam dinding UTC; tipe lain tanpa konversi', () => {
  const { converter } = oracledb.fetchTypeHandler({ dbType: oracledb.DB_TYPE_TIMESTAMP });
  assert.equal(oracledb.fetchTypeHandler({ dbType: oracledb.DB_TYPE_DATE }).converter, converter);
  const local = new Date(2026, 11, 29, 9, 30, 15, 250); // 09:30:15.250 jam lokal proses
  assert.equal(converter(local).toISOString(), '2026-12-29T09:30:15.250Z');
  assert.equal(converter(null), null);
  assert.equal(converter('teks'), 'teks');
  assert.equal(oracledb.fetchTypeHandler({ dbType: oracledb.DB_TYPE_VARCHAR }), undefined);
  assert.equal(oracledb.outFormat, oracledb.OUT_FORMAT_OBJECT);
});

test('error unique: error asli Oracle dipertahankan agar nama constraint terbaca', () => {
  const instance = new Sequelize({ dialect: 'oracle', dialectModule: oracledb, logging: false });
  keepOracleErrorOnUniqueViolation(instance);
  const patched = instance.dialect.Query.prototype.formatError;
  keepOracleErrorOnUniqueViolation(instance);
  assert.equal(instance.dialect.Query.prototype.formatError, patched, 'tidak dibungkus dua kali');

  const query = Object.assign(Object.create(instance.dialect.Query.prototype), { options: {}, sql: '' });
  const unique = Object.assign(new Error('ORA-00001: unique constraint (BHAP.UK_EMAIL) violated'), { errorNum: 1 });
  const formatted = patched.call(query, unique);
  assert.equal(formatted.name, 'SequelizeUniqueConstraintError');
  assert.equal(formatted.original, unique);
  assert.equal(formatted.parent, unique);

  const other = new Error('ORA-12345: lain');
  assert.notEqual(patched.call(query, other).name, 'SequelizeUniqueConstraintError');
});

test('siklus hidup: belum init -> error jelas; init sekali; withConnection selalu melepas koneksi; close', async () => {
  assert.throws(() => getSequelize(), /Database belum diinisialisasi/);
  await closeDatabase(); // belum init: tidak melakukan apa-apa

  const authenticate = mock.method(Sequelize.prototype, 'authenticate', async () => {});
  const instance = await initDatabase(CONFIG);
  assert.equal(await initDatabase(CONFIG), instance, 'pemanggilan kedua memakai instance yang sama');
  assert.equal(authenticate.mock.callCount(), 1);
  assert.equal(getSequelize(), instance);
  assert.equal(instance.config.pool.idle, 60_000);

  // Hook afterConnect menyetel zona waktu sesi ke UTC.
  const execute = mock.fn(async () => {});
  await instance.runHooks('afterConnect', { execute });
  assert.equal(execute.mock.calls[0].arguments[0], "ALTER SESSION SET TIME_ZONE = '+00:00'");

  const connection = { id: 'c1' };
  const release = mock.method(instance.connectionManager, 'releaseConnection', async () => {});
  mock.method(instance.connectionManager, 'getConnection', async () => connection);
  assert.equal(await withConnection(async (c) => c.id), 'c1');
  await assert.rejects(withConnection(async () => { throw new Error('ORA-00942'); }), /ORA-00942/);
  assert.equal(release.mock.callCount(), 2);

  const close = mock.method(instance, 'close', async () => {});
  await closeDatabase();
  assert.equal(close.mock.callCount(), 1);
  assert.throws(() => getSequelize(), /belum diinisialisasi/);

  await initDatabase({ ...CONFIG, poolTimeout: 5 });
  assert.equal(getSequelize().config.pool.idle, 5000);
  mock.restoreAll();
});
