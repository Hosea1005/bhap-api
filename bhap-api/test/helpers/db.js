import { mock } from 'node:test';

import { Sequelize } from 'sequelize';

import { initDatabase, getSequelize } from '../../src/database/connection.js';
import { configurePii } from '../../src/database/pii.js';

/**
 * Sequelize asli (dialect oracle) dengan model dan relasi terdaftar, tanpa
 * koneksi: authenticate ditiru. Query model dan SQL mentah ditiru per test
 * lewat stubModel/stubQuery, jadi test tidak pernah menyentuh Oracle.
 */
export async function initTestDatabase() {
  const authenticate = mock.method(Sequelize.prototype, 'authenticate', async () => {});
  await initDatabase({ user: 'test', password: 'test', connectString: 'test', poolMin: 0, poolMax: 1 });
  authenticate.mock.restore();
  // Kunci test dari helpers/env.js (32 byte nol), sama dengan yang dipakai app.
  configurePii(process.env.FIELD_ENCRYPTION_KEY);
  return getSequelize();
}

/**
 * Meniru method statis model. answers: { findAll: rows, count: 2, create: (values) => ... }.
 * Nilai biasa dikembalikan apa adanya; fungsi dipanggil dengan argumen aslinya.
 * @returns {Record<string, import('node:test').Mock<Function>>}
 */
export function stubModel(Model, answers) {
  const mocks = {};
  for (const [method, answer] of Object.entries(answers)) {
    mocks[method] = mock.method(Model, method, async (...args) =>
      typeof answer === 'function' ? answer(...args) : answer
    );
  }
  return mocks;
}

/** Meniru sequelize.query (SQL mentah). answer: baris, atau fungsi (sql, options) => baris. */
export function stubQuery(answer) {
  return mock.method(getSequelize(), 'query', async (sql, options) =>
    typeof answer === 'function' ? answer(sql, options) : answer
  );
}

/** Argumen panggilan ke-n dari sebuah mock. */
export const args = (fn, n = 0) => fn.mock.calls[n].arguments;

/** Transaksi palsu yang diteruskan repository ke setiap query. */
export const TX = Object.freeze({ transaction: { id: 'tx-test' }, connection: {} });

/** SQL dari Sequelize.literal / fn untuk dicocokkan di assertion. */
export const literalText = (value) => value?.val ?? value;
