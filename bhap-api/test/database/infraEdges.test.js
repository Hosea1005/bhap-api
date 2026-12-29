import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

// Urutan penting: pii() dicek SEBELUM ada yang memanggil configurePii di proses ini.
import pii, { configurePii } from '../../src/database/pii.js';
import BaseRepository from '../../src/database/BaseRepository.js';
import { ORA, translateOracleError, constraintName } from '../../src/database/oracleErrors.js';
import { authenticate, authorize } from '../../src/middlewares/auth.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { findFileIssue } from '../../src/middlewares/fileIntegrity.js';

test('pii(): belum dikonfigurasi -> pesan jelas; setelah dikonfigurasi -> cipher yang sama', () => {
  assert.throws(() => pii(), /Enkripsi data nasabah belum dikonfigurasi/);
  const cipher = configurePii(Buffer.alloc(32, 1).toString('base64'));
  assert.equal(pii(), cipher);
});

test('BaseRepository.first/all', () => {
  assert.equal(BaseRepository.first({ rows: [{ A: 1 }, { A: 2 }] }, (r) => r.A), 1);
  assert.equal(BaseRepository.first({ rows: [] }, (r) => r), null);
  assert.equal(BaseRepository.first({}, (r) => r), null);
  assert.deepEqual(BaseRepository.all({}, (r) => r), []);
});

test('error Oracle diterjemahkan per kode', () => {
  const ora = (errorNum, message = `ORA-${errorNum}`) => Object.assign(new Error(message), { errorNum });
  const cases = [
    [ORA.FK_CHILD_EXISTS, 'DUPLICATE', /masih dipakai oleh data lain/],
    [ORA.FK_PARENT_MISSING, 'VALIDATION_FAILED', /acuan yang dirujuk tidak ditemukan/],
    [ORA.CHECK_VIOLATED, 'BUSINESS_RULE_VIOLATED', /melanggar aturan data/],
    [ORA.NOT_NULL, 'VALIDATION_FAILED', /kolom wajib/],
    [ORA.VALUE_TOO_LARGE, 'VALIDATION_FAILED', /melebihi panjang kolom/],
    [ORA.ZERO_DIVIDE, 'BUSINESS_RULE_VIOLATED', /pembagi/],
  ];
  for (const [errorNum, code, message] of cases) {
    const translated = translateOracleError(ora(errorNum));
    assert.equal(translated.code, code, `ORA-${errorNum}`);
    assert.match(translated.message, message);
  }
  const unknown = ora(904);
  assert.equal(translateOracleError(unknown), unknown, 'kode lain diteruskan apa adanya');
  assert.equal(translateOracleError({ parent: ora(1400) }).code, 'VALIDATION_FAILED', 'dibungkus Sequelize lewat .parent');
  assert.equal(constraintName('tanpa kurung'), null);
  assert.equal(constraintName(undefined), null);
});

function authApp({ user, payload = { sub: 7 } } = {}) {
  return authenticate({
    tokenService: { verifyAccessToken: () => payload },
    users: { findById: async () => user },
  });
}
const run = (middleware, req) => new Promise((resolve) => { middleware(req, {}, (error) => resolve({ error, req })); });

test('authenticate: pengguna hilang atau nonaktif ditolak walau token valid', async () => {
  const req = () => ({ headers: { authorization: 'Bearer t' } });
  const missing = await run(authApp({ user: null }), req());
  assert.equal(missing.error.code, 'TOKEN_INVALID');
  assert.match(missing.error.message, /Pengguna tidak ditemukan/);
  const inactive = await run(authApp({ user: { appUsersId: 7, isActive: false } }), req());
  assert.equal(inactive.error.code, 'TOKEN_INVALID');
  const active = await run(authApp({ user: { appUsersId: 7, isActive: true, role: 'NASABAH' } }), req());
  assert.equal(active.error, undefined);
  assert.equal(active.req.user.appUsersId, 7);
});

test('authorize tanpa authenticate sebelumnya -> 401, bukan 403', async () => {
  const { error } = await run(authorize('ADMIN'), {});
  assert.equal(error.code, 'TOKEN_MISSING');
});

test('errorHandler: error tak terduga tanpa req.log dicatat ke console, klien dapat pesan umum', () => {
  const consoleError = mock.method(console, 'error', () => {});
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, headersSent: false };
  errorHandler(new Error('ORA-00942: table or view does not exist (BHAP.GRY_X)'), {}, res, () => {});
  assert.equal(res.statusCode, 500);
  assert.doesNotMatch(JSON.stringify(res.body), /ORA-00942|GRY_X/);
  assert.equal(consoleError.mock.callCount(), 1);
  mock.restoreAll();
});

/** JPEG minimal: SOI, segmen opsional, SOFn berisi ukuran, EOI. */
function jpeg(segments) {
  return Buffer.concat([Buffer.from([0xff, 0xd8]), ...segments, Buffer.from([0xff, 0xd9])]);
}
const sof = (marker, height, width) => Buffer.from([0xff, marker, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
const dht = Buffer.from([0xff, 0xc4, 0x00, 0x04, 0x00, 0x00]);

test('JPEG: byte pengisi dan segmen DHT dilewati; ukuran dibaca dari SOF', () => {
  const padded = jpeg([Buffer.from([0xff]), app0, dht, sof(0xc2, 600, 800)]);
  assert.equal(findFileIssue(padded, 'image/jpeg', { minImageSide: 300 }), null);
  assert.equal(findFileIssue(padded, 'image/jpeg', { minImageSide: 700 }), 'IMAGE_TOO_SMALL');
});

test('JPEG rusak: bukan penanda, panjang segmen < 2, tanpa SOF, tanpa EOI', () => {
  assert.equal(findFileIssue(jpeg([Buffer.from([0x00, 0x11, 0, 0, 0, 0, 0, 0, 0, 0])]), 'image/jpeg'), 'CORRUPTED');
  assert.equal(findFileIssue(jpeg([Buffer.from([0xff, 0xe1, 0x00, 0x01, 0, 0, 0, 0, 0, 0])]), 'image/jpeg'), 'CORRUPTED');
  assert.equal(findFileIssue(jpeg([app0]), 'image/jpeg'), 'CORRUPTED');
  assert.equal(findFileIssue(Buffer.concat([Buffer.from([0xff, 0xd8]), sof(0xc0, 600, 800)]), 'image/jpeg'), 'CORRUPTED');
});
