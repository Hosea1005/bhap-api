import test from 'node:test';
import assert from 'node:assert/strict';

import { Sequelize } from 'sequelize';

import { oracledb, keepOracleErrorOnUniqueViolation } from '../../src/database/connection.js';
import { translateOracleError } from '../../src/database/oracleErrors.js';
import { plain, pageOptions } from '../../src/database/mapper.js';
import { formatTanggal } from '../../src/repositories/statusHistoryRepository.js';
import { ConflictError } from '../../src/errors/index.js';

/** Bentuk error Sequelize: error node-oracledb asli ada di .original/.parent. */
function sequelizeWrapped(name, errorNum, message) {
  const original = Object.assign(new Error(message), { errorNum });
  return Object.assign(new Error(message), { name, original, parent: original });
}

test('error Oracle yang dibungkus Sequelize tetap diterjemahkan', () => {
  const duplicate = translateOracleError(
    sequelizeWrapped('SequelizeUniqueConstraintError', 1, 'ORA-00001: unique constraint (BHAP_DEV.UQ_GRY_APPLICATIONS_NUMBER) violated')
  );
  assert.ok(duplicate instanceof ConflictError);
  assert.equal(duplicate.message, 'Nomor pengajuan tersebut sudah dipakai.');

  const check = translateOracleError(sequelizeWrapped('SequelizeDatabaseError', 2290, 'ORA-02290: x'));
  assert.equal(check.code, 'BUSINESS_RULE_VIOLATED');
});

test('ORA-00001 dari dialect oracle Sequelize tetap membawa error aslinya (409 + pesan ramah)', () => {
  // Instance tanpa koneksi: hanya memakai formatError milik dialect.
  const instance = new Sequelize({ dialect: 'oracle', dialectModule: oracledb, logging: false });
  keepOracleErrorOnUniqueViolation(instance);
  const oracleError = Object.assign(
    new Error('ORA-00001: unique constraint (BHAP_DEV.UQ_GRY_APPLICATIONS_NUMBER) violated'),
    { errorNum: 1 }
  );
  const formatted = instance.dialect.Query.prototype.formatError.call({ model: null }, oracleError);

  assert.equal(formatted.name, 'SequelizeUniqueConstraintError');
  assert.equal(formatted.original, oracleError);
  const translated = translateOracleError(formatted);
  assert.ok(translated instanceof ConflictError);
  assert.equal(translated.message, 'Nomor pengajuan tersebut sudah dipakai.');
});

test('error Sequelize tanpa kode ORA diteruskan apa adanya', () => {
  const error = Object.assign(new Error('koneksi putus'), { name: 'SequelizeConnectionError' });
  assert.equal(translateOracleError(error), error);
});

test('plain: kunci tetap, Date jadi ISO, include bersarang ikut diproses', () => {
  const row = {
    applicationsId: 7,
    submittedAt: new Date('2026-12-12T01:02:03.004Z'),
    property: { name: 'Rumah A', createdAt: new Date('2026-01-02T00:00:00Z') },
    notes: null,
  };
  assert.deepEqual(plain(row), {
    applicationsId: 7,
    submittedAt: '2026-12-12T01:02:03.004Z',
    property: { name: 'Rumah A', createdAt: '2026-01-02T00:00:00.000Z' },
    notes: null,
  });
});

test('pageOptions: halaman -> offset/limit', () => {
  assert.deepEqual(pageOptions({ page: 3, pageSize: 20 }), { offset: 40, limit: 20 });
});

test('formatTanggal sama dengan TO_CHAR FMDD Month YYYY berbahasa Indonesia', () => {
  assert.equal(formatTanggal(new Date('2027-01-05T00:00:00Z')), '5 Januari 2027');
  assert.equal(formatTanggal(new Date('2026-12-31T00:00:00Z')), '31 Desember 2026');
  assert.equal(formatTanggal(null), '-');
});
