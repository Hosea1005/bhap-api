import '../helpers/env.js';

import test from 'node:test';
import assert from 'node:assert/strict';

import FieldCipher from '../../src/database/FieldCipher.js';
import { maskValue } from '../../src/utils/maskPii.js';

// Kunci uji: byte 1..32 -- sama dengan FieldCryptoTest di service auth.
const KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)).toString('base64');
const cipher = new FieldCipher(KEY);

test('FieldCipher: enkripsi lalu dekripsi kembali ke nilai asli', () => {
  const encrypted = cipher.encrypt('3201234567890001');
  assert.ok(encrypted.startsWith('enc:v1:'));
  assert.doesNotMatch(encrypted, /3201234567890001/);
  assert.equal(cipher.decrypt(encrypted), '3201234567890001');
});

test('FieldCipher: angka dan tanggal kembali ke tipe aslinya', () => {
  assert.equal(cipher.decryptNumber(cipher.encrypt(15000000)), 15000000);
  assert.equal(cipher.decryptNumber(cipher.encrypt(0)), 0);
  assert.equal(cipher.decryptDate(cipher.encrypt('1990-05-17')), '1990-05-17');
});

test('FieldCipher: nilai yang sama menghasilkan ciphertext berbeda (IV acak)', () => {
  assert.notEqual(cipher.encrypt('081234567890'), cipher.encrypt('081234567890'));
});

test('FieldCipher: data lama (plaintext, NUMBER, DATE) tetap terbaca', () => {
  assert.equal(cipher.decrypt('081234567890'), '081234567890');
  assert.equal(cipher.decryptNumber(5000000), 5000000);
  assert.equal(cipher.decryptDate(new Date('1990-05-17T00:00:00Z')), '1990-05-17');
  assert.equal(cipher.decrypt(null), null);
  assert.equal(cipher.encrypt(null), null);
});

test('FieldCipher: membaca ciphertext buatan service auth (Java)', () => {
  // Dibuat FieldCrypto (Java) / FieldCipher dengan kunci uji yang sama.
  const fromAuth = 'enc:v1:64WdZygMJSKiSDMi3RRlpvgZh8YgifKSTv5FfCbGD/zkDq3PWBWbBA==';
  assert.equal(cipher.decrypt(fromAuth), '081234567890');
});

test('FieldCipher: kunci salah atau ciphertext diubah ditolak', () => {
  const encrypted = cipher.encrypt('rahasia');
  assert.throws(() => new FieldCipher(Buffer.alloc(32).toString('base64')).decrypt(encrypted));
  assert.throws(() => cipher.decrypt(`${encrypted.slice(0, -4)}AAA=`));
  assert.throws(() => new FieldCipher('pendek'));
});

test('maskValue: data nasabah di log di-mask sebagian, kredensial dan angka dihapus', () => {
  assert.equal(maskValue('3201234567890001', 'nik'), '3201********0001');
  assert.equal(maskValue('081234567890', 'phone'), '0812*****890');
  assert.equal(maskValue('budi@example.com', 'email'), 'b***@example.com');
  assert.equal(maskValue('Budi Santoso', 'ktpName'), 'B*** S***');
  assert.equal(maskValue(15000000, 'monthlyIncome'), '[REDACTED]');
  assert.equal(maskValue('1990-05-17', 'birthDate'), '[REDACTED]');
  assert.equal(maskValue('rahasia123', 'password'), '[REDACTED]');
});

test('FieldCipher: blind index email sama dengan service auth (Java) dan stabil', () => {
  assert.equal(
    cipher.blindIndex('andi@example.com'),
    'bc479c030c92981c654ecb0023d8bb7d08f8a49c6cf8780ad832aa3e6e2e862b'
  );
  assert.equal(cipher.blindIndex('andi@example.com'), cipher.blindIndex('andi@example.com'));
  assert.notEqual(cipher.blindIndex('andi@example.com'), cipher.blindIndex('siti@example.com'));
});

test('FieldCipher: decryptDeep membuka payload outbox bersarang', () => {
  const payload = {
    applicationsId: 7,
    applicant: { appUsersId: 3, name: cipher.encrypt('Andi'), email: cipher.encrypt('andi@example.com') },
  };
  assert.deepEqual(cipher.decryptDeep(payload), {
    applicationsId: 7,
    applicant: { appUsersId: 3, name: 'Andi', email: 'andi@example.com' },
  });
});
