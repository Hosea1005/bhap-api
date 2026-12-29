import test, { mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import oracledb from 'oracledb';
import { Sequelize } from 'sequelize';

import { initDatabase, ping, closeDatabase } from '../src/database/connection.js';
import Notification from '../src/database/models/Notification.js';

afterEach(async () => {
  mock.restoreAll();
});

const config = { user: 'u', password: 'p', connectString: 'db:1521/X', poolMin: 1, poolMax: 4 };

function stubSequelize() {
  return {
    authenticate: mock.method(Sequelize.prototype, 'authenticate', async () => {}),
    query: mock.method(Sequelize.prototype, 'query', async () => [[{ 1: 1 }]]),
    close: mock.method(Sequelize.prototype, 'close', async () => {}),
  };
}

test('ping sebelum init ditolak', async () => {
  await assert.rejects(ping(), /belum diinisialisasi/);
});

test('closeDatabase sebelum init tidak melakukan apa-apa', async () => {
  const { close } = stubSequelize();
  await closeDatabase();
  assert.equal(close.mock.callCount(), 0);
});

test('initDatabase: sekali saja, memakai konfigurasi, model terdaftar, sesi diset UTC', async () => {
  const { authenticate, query, close } = stubSequelize();
  const instance = await initDatabase(config);
  assert.equal(await initDatabase(config), instance);
  assert.equal(authenticate.mock.callCount(), 1);

  assert.equal(instance.getDialect(), 'oracle');
  assert.equal(instance.config.username, 'u');
  assert.equal(instance.config.pool.max, 4);
  assert.equal(instance.options.dialectOptions.connectString, 'db:1521/X');
  assert.equal(Notification.sequelize, instance);
  assert.equal(Notification.getTableName(), 'GRY_NOTIFICATIONS');
  assert.equal(Notification.rawAttributes.eventId.field, 'EVENT_ID');

  const executed = [];
  await instance.runHooks('afterConnect', { execute: async (sql) => executed.push(sql) });
  assert.deepEqual(executed, ["ALTER SESSION SET TIME_ZONE = '+00:00'"]);

  await ping();
  assert.equal(query.mock.calls[0].arguments[0], 'SELECT 1 FROM dual');

  await closeDatabase();
  assert.equal(close.mock.callCount(), 1);
  await assert.rejects(ping(), /belum diinisialisasi/);
});

test('oracledb: CLOB dibaca string, hasil berupa objek', () => {
  assert.deepEqual(oracledb.fetchAsString, [oracledb.CLOB]);
  assert.equal(oracledb.outFormat, oracledb.OUT_FORMAT_OBJECT);
});

test('DATE/TIMESTAMP dibaca sebagai jam UTC; tipe lain tidak diubah', () => {
  const handler = oracledb.fetchTypeHandler;
  for (const dbType of [oracledb.DB_TYPE_DATE, oracledb.DB_TYPE_TIMESTAMP]) {
    const { converter } = handler({ dbType });
    // Driver Thin membentuk Date dari jam dinding lokal; konverter membaca ulang sebagai UTC.
    const local = new Date(2026, 11, 29, 8, 30, 15, 250);
    assert.equal(converter(local).toISOString(), '2026-12-29T08:30:15.250Z');
    assert.equal(converter(null), null);
  }
  assert.equal(handler({ dbType: oracledb.DB_TYPE_VARCHAR }), undefined);
});
