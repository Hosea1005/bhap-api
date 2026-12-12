import FieldCipher from './FieldCipher.js';

/**
 * FieldCipher bersama untuk seluruh repository.
 *
 * Dipasang SEKALI saat aplikasi dirakit (container.js -> configurePii), sama
 * seperti pool database: repository tidak membaca config sendiri.
 */
let cipher = null;

function configurePii(keyBase64) {
  cipher = new FieldCipher(keyBase64);
  return cipher;
}

function pii() {
  if (!cipher) {
    throw new Error('Enkripsi data nasabah belum dikonfigurasi. Panggil configurePii() saat aplikasi start.');
  }
  return cipher;
}

export { configurePii };
export default pii;
