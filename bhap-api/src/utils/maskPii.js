/**
 * Masking data nasabah untuk LOG (bukan untuk response API).
 *
 * Log tetap berguna untuk menelusuri masalah ("NIK 3201********0001 gagal
 * diverifikasi") tanpa pernah memuat nilai utuhnya. Kredensial dan nilai
 * keuangan tidak disisakan sama sekali.
 */

const FULL = '[REDACTED]';

// Kredensial: tidak ada bagian yang boleh terlihat.
const SECRET_KEYS = new Set([
  'authorization', 'cookie', 'set-cookie', 'password', 'oldpassword', 'newpassword',
  'confirmpassword', 'token', 'refreshtoken', 'accesstoken', 'pin',
]);

// Angka dan tanggal pribadi: tidak berguna kalau disisakan sebagian.
const HIDDEN_KEYS = new Set([
  'monthlyincome', 'existinginstallment', 'birthdate', 'placeofbirth', 'religion',
  'bloodtype', 'maritalstatus', 'address', 'rtrw', 'village', 'district',
]);

/** Sisakan `head` karakter awal dan `tail` karakter akhir. */
function keepEnds(text, head, tail) {
  if (text.length <= head + tail) return '*'.repeat(text.length);
  return text.slice(0, head) + '*'.repeat(text.length - head - tail) + text.slice(-tail);
}

function maskEmail(text) {
  const at = text.indexOf('@');
  if (at < 1) return keepEnds(text, 1, 0);
  return `${text[0]}***${text.slice(at)}`;
}

/** Nama orang: huruf pertama tiap kata. "Budi Santoso" -> "B*** S***". */
function maskName(text) {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${word[0]}***`)
    .join(' ');
}

/**
 * @param {unknown} value nilai asli
 * @param {string} key nama field terakhir di path (mis. 'nik', 'phone')
 */
function maskValue(value, key = '') {
  if (value === null || value === undefined) return value;
  const k = String(key).toLowerCase().replace(/[^a-z-]/g, '');
  if (SECRET_KEYS.has(k) || HIDDEN_KEYS.has(k)) return FULL;
  if (typeof value === 'object') return FULL;

  const text = String(value);
  if (k === 'email' || k.endsWith('email')) return maskEmail(text);
  if (k === 'nik' || k.startsWith('npwp')) return k === 'npwpname' ? maskName(text) : keepEnds(text, 4, 4);
  if (k.endsWith('phone')) return keepEnds(text, 4, 3);
  if (k.endsWith('name')) return maskName(text);
  return keepEnds(text, 1, 1);
}

/** Censor untuk opsi `redact` Pino: (value, path[]) => nilai pengganti. */
function pinoCensor(value, path) {
  return maskValue(value, Array.isArray(path) ? path[path.length - 1] : path);
}

export { maskValue, pinoCensor, FULL };
