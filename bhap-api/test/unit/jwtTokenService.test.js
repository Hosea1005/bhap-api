import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import jwt from 'jsonwebtoken';

import JwtTokenService from '../../src/integrations/security/JwtTokenService.js';

/**
 * Token yang diterbitkan service auth (Java): RS256, iss=bhap-auth,
 * aud=bhap-business, sub berupa string. Pasangan key dibuat di sini supaya
 * test tidak bergantung pada berkas key service auth.
 */
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const service = new JwtTokenService({ publicKey, issuer: 'bhap-auth', audience: 'bhap-business' });

const sign = (payload = {}, options = {}) =>
  jwt.sign({ role: 'NASABAH', ...payload }, privateKey, {
    algorithm: 'RS256',
    subject: '42',
    issuer: 'bhap-auth',
    audience: 'bhap-business',
    expiresIn: '15m',
    ...options,
  });

const rejectsWith = (token, code) =>
  assert.throws(() => service.verifyAccessToken(token), (error) => error.code === code);

test('token RS256 dari service auth diterima; sub diubah ke angka', () => {
  const payload = service.verifyAccessToken(sign());
  assert.equal(payload.sub, 42);
  assert.equal(payload.role, 'NASABAH');
});

test('token kedaluwarsa -> TOKEN_EXPIRED (klien lalu refresh)', () => {
  rejectsWith(sign({}, { expiresIn: -10 }), 'TOKEN_EXPIRED');
});

test('issuer atau audience lain ditolak', () => {
  rejectsWith(sign({}, { issuer: 'bhap-api' }), 'TOKEN_INVALID');
  rejectsWith(sign({}, { audience: 'lain' }), 'TOKEN_INVALID');
});

test('token dari private key lain ditolak', () => {
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const forged = jwt.sign({ role: 'ADMIN' }, other, {
    algorithm: 'RS256',
    subject: '1',
    issuer: 'bhap-auth',
    audience: 'bhap-business',
  });
  rejectsWith(forged, 'TOKEN_INVALID');
});

test('serangan algorithm confusion (HS256 ditandatangani public key) ditolak', () => {
  // Header dan tanda tangan dibuat manual: jsonwebtoken sendiri menolak
  // menandatangani HS256 dengan PEM, tapi penyerang tidak memakai library ini.
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    sub: '1', role: 'ADMIN', iss: 'bhap-auth', aud: 'bhap-business', iat: now, exp: now + 600,
  })}`;
  const signature = crypto.createHmac('sha256', publicKey).update(unsigned).digest('base64url');
  rejectsWith(`${unsigned}.${signature}`, 'TOKEN_INVALID');
});

test('token tanpa tanda tangan (alg none) ditolak', () => {
  rejectsWith(jwt.sign({ role: 'ADMIN', sub: '1' }, null, { algorithm: 'none' }), 'TOKEN_INVALID');
});

test('sub yang bukan id angka positif ditolak', () => {
  rejectsWith(sign({}, { subject: 'abc' }), 'TOKEN_INVALID');
  rejectsWith(sign({}, { subject: '0' }), 'TOKEN_INVALID');
});
