import crypto from 'node:crypto';

/**
 * Enkripsi per kolom untuk data nasabah yang rahasia (NIK, data KTP/NPWP,
 * penghasilan, tanggal lahir, alamat, HP, ...).
 *
 * Database hanya menyimpan ciphertext; repository mendekripsi saat membaca,
 * jadi response API tetap berisi nilai asli. Siapa pun yang hanya memegang
 * isi database (dump, backup, akses SQL langsung) tidak bisa membacanya tanpa
 * FIELD_ENCRYPTION_KEY.
 *
 * Format (SAMA PERSIS dengan bhapi.api.auth.security.FieldCrypto di service
 * auth, karena kolom gry_app_users.phone ditulis auth dan dibaca bhap-api):
 *
 *   enc:v1:<base64( iv[12] || ciphertext || tag[16] )>
 *
 * AES-256-GCM: selain merahasiakan, juga mendeteksi ciphertext yang diubah
 * (decrypt melempar). IV acak per nilai, jadi dua NIK yang sama menghasilkan
 * ciphertext berbeda -- akibatnya kolom terenkripsi TIDAK bisa dicari dengan
 * WHERE kolom = :nilai. Saat ini tidak ada query yang membutuhkannya.
 *
 * Nilai tanpa prefix "enc:v1:" dikembalikan apa adanya: data lama yang belum
 * di-backfill (scripts/encrypt-pii.js) tetap terbaca.
 */
const PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;

// Kunci blind index diturunkan dari kunci enkripsi, sama dengan FieldCrypto (Java).
const INDEX_CONTEXT = 'bhap:blind-index:v1';

class FieldCipher {
  #key;
  #indexKey;

  /** @param {string} keyBase64 32 byte acak, base64 (openssl rand -base64 32) */
  constructor(keyBase64) {
    const key = Buffer.from(String(keyBase64 ?? ''), 'base64');
    if (key.length !== 32) {
      throw new Error('FIELD_ENCRYPTION_KEY harus 32 byte dalam base64 (buat dengan: openssl rand -base64 32).');
    }
    this.#key = key;
    this.#indexKey = crypto.createHmac('sha256', key).update(INDEX_CONTEXT).digest();
  }

  /**
   * Blind index: HMAC-SHA256 (hex) dari nilai yang sudah dinormalkan. Selalu
   * sama untuk input yang sama, jadi bisa dicari dengan WHERE kolom_hash = :x
   * dan dijaga UNIQUE -- tanpa menyimpan nilainya. Dipakai untuk email
   * (gry_app_users.email_hash). Penormalan (trim + huruf kecil) tugas pemanggil.
   */
  blindIndex(value) {
    if (value === null || value === undefined) return null;
    return crypto.createHmac('sha256', this.#indexKey).update(String(value), 'utf8').digest('hex');
  }

  static isEncrypted(value) {
    return typeof value === 'string' && value.startsWith(PREFIX);
  }

  /** null/undefined tetap null; nilai lain diubah ke string lalu dienkripsi. */
  encrypt(value) {
    if (value === null || value === undefined) return null;
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.#key, iv);
    const body = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
    return PREFIX + Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64');
  }

  decrypt(value) {
    if (value === null || value === undefined) return null;
    if (!FieldCipher.isEncrypted(value)) return value;
    const raw = Buffer.from(value.slice(PREFIX.length), 'base64');
    if (raw.length < IV_BYTES + TAG_BYTES) throw new Error('Ciphertext kolom rusak.');
    const iv = raw.subarray(0, IV_BYTES);
    const tag = raw.subarray(raw.length - TAG_BYTES);
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.#key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]).toString('utf8');
  }

  /** Mendekripsi setiap string berprefix enc:v1: di objek/array (bersarang). */
  decryptDeep(value) {
    if (typeof value === 'string') return this.decrypt(value);
    if (Array.isArray(value)) return value.map((item) => this.decryptDeep(item));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.decryptDeep(v)]));
    }
    return value;
  }

  /** Kolom angka (penghasilan, cicilan) yang disimpan terenkripsi. */
  decryptNumber(value) {
    const plain = this.decrypt(value);
    if (plain === null || plain === '') return null;
    const number = Number(plain);
    return Number.isFinite(number) ? number : null;
  }

  /** Kolom tanggal (YYYY-MM-DD) yang disimpan terenkripsi. */
  decryptDate(value) {
    const plain = this.decrypt(value);
    if (plain === null || plain === '') return null;
    if (plain instanceof Date) return plain.toISOString().slice(0, 10);
    return String(plain).slice(0, 10);
  }
}

export { PREFIX };
export default FieldCipher;
