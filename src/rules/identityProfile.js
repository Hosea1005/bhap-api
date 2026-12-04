import { DOCUMENT_TYPE } from '../constants.js';

/**
 * Mengubah hasil ekstraksi KTP/NPWP menjadi nilai yang aman disimpan di
 * gry_app_users (kolomnya ada di sql/08-identitas-user.sql).
 *
 * Keluaran model AI tidak bisa dipercaya bentuknya: nilai yang tidak sesuai
 * format dibuang (null), dan teks dipotong sepanjang kolomnya supaya tidak
 * berakhir sebagai ORA-12899.
 */

// [field hasil ekstraksi, nama properti yang disimpan, panjang kolom]
const TEXT_FIELDS = Object.freeze({
  [DOCUMENT_TYPE.KTP]: [
    ['name', 'ktpName', 150],
    ['placeOfBirth', 'placeOfBirth', 100],
    ['gender', 'gender', 20],
    ['bloodType', 'bloodType', 5],
    ['address', 'address', 300],
    ['rtRw', 'rtRw', 10],
    ['village', 'village', 100],
    ['district', 'district', 100],
    ['religion', 'religion', 30],
    ['maritalStatus', 'maritalStatus', 30],
    ['occupation', 'occupation', 100],
    ['nationality', 'nationality', 30],
    ['validUntil', 'ktpValidUntil', 20],
  ],
  [DOCUMENT_TYPE.NPWP]: [['name', 'npwpName', 150]],
});

/** Dipotong per byte, karena VARCHAR2(n) secara default dihitung dalam byte. */
function text(value, maxBytes) {
  if (typeof value !== 'string') return null;
  let result = value.trim().slice(0, maxBytes);
  while (new TextEncoder().encode(result).length > maxBytes) result = result.slice(0, -1);
  return result || null;
}

function nik(value) {
  const digits = String(value ?? '').replace(/\s/g, '');
  return /^\d{16}$/.test(digits) ? digits : null;
}

// Format lama 15 digit (dengan titik dan strip) maupun baru 16 digit.
function npwpNumber(value) {
  const cleaned = String(value ?? '').trim();
  const digits = cleaned.replace(/[.\-\s]/g, '');
  return /^\d{15,16}$/.test(digits) && cleaned.length <= 25 ? cleaned : null;
}

function date(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  // new Date menerima 2026-02-30 lalu menggesernya; dibandingkan balik.
  const valid = !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  return valid ? value : null;
}

/**
 * @param {string} docType
 * @param {Record<string, unknown>} fields hasil ekstraksi
 * @returns {Record<string, string> | null} hanya field yang terbaca; null kalau
 *   jenis dokumennya bukan KTP/NPWP atau tidak ada satu pun yang layak simpan
 */
function toIdentityProfile(docType, fields = {}) {
  const columns = TEXT_FIELDS[docType];
  if (!columns) return null;

  const profile = Object.fromEntries(
    columns.map(([from, to, max]) => [to, text(fields[from], max)])
  );
  if (docType === DOCUMENT_TYPE.KTP) {
    profile.nik = nik(fields.nik);
    profile.birthDate = date(fields.birthDate);
  } else {
    profile.npwpNumber = npwpNumber(fields.npwp);
  }

  const readable = Object.entries(profile).filter(([, value]) => value !== null);
  return readable.length > 0 ? Object.fromEntries(readable) : null;
}

export { toIdentityProfile };
