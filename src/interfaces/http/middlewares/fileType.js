'use strict';

/**
 * Jenis berkas ditentukan dari byte awalnya (magic bytes). Header Content-Type
 * dan nama berkas ditentukan pengirim, jadi keduanya bisa berbohong.
 */
const SIGNATURES = Object.freeze([
  { mimeType: 'image/jpeg', bytes: Buffer.from([0xff, 0xd8, 0xff]) },
  { mimeType: 'image/png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { mimeType: 'application/pdf', bytes: Buffer.from('%PDF-') },
]);

/** @returns {string|null} */
function detectMimeType(buffer) {
  const match = SIGNATURES.find(({ bytes }) => buffer.subarray(0, bytes.length).equals(bytes));
  return match?.mimeType ?? null;
}

module.exports = { detectMimeType };
