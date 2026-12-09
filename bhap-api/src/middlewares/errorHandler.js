import { AppError } from '../errors/index.js';
import { fail } from '../presenters/response.js';

/**
 * Satu-satunya tempat error diterjemahkan menjadi status HTTP.
 *
 * Service melempar error domain yang membawa `code`; di sinilah `code` itu
 * dipetakan ke status. Keuntungannya terlihat saat menambah endpoint: tidak
 * ada lagi `res.status(409)` yang tersebar dan berbeda-beda untuk kasus yang
 * sama.
 */

const STATUS_BY_CODE = Object.freeze({
  VALIDATION_FAILED: 400,
  TOKEN_MISSING: 401,
  TOKEN_EXPIRED: 401,
  TOKEN_INVALID: 401,
  CREDENTIALS_INVALID: 401,
  ROLE_FORBIDDEN: 403,
  NOT_OWNER: 403,
  NOT_FOUND: 404,
  DUPLICATE: 409,
  INVALID_STATE_TRANSITION: 409,
  DOCUMENTS_INCOMPLETE: 409,
  FILE_TOO_LARGE: 413,
  PAYLOAD_TOO_LARGE: 413,
  FILE_TYPE_UNSUPPORTED: 415,
  BUSINESS_RULE_VIOLATED: 422,
  RATE_LIMITED: 429,
  AI_UNAVAILABLE: 503,
  IDENTITY_VERIFICATION_UNAVAILABLE: 503,
  CREDIT_BUREAU_UNAVAILABLE: 503,
});

function notFoundHandler(req, res) {
  return fail(res, 404, 'NOT_FOUND', `Endpoint ${req.method} ${req.originalUrl} tidak ada.`);
}

// Pesan busboy (parser multipart di balik multer) untuk body yang rusak.
const MALFORMED_MULTIPART = /^(Unexpected end of (form|multipart data)|Multipart: Boundary not found|Malformed (part header|content type))/;

/**
 * Kesalahan di sisi pengirim yang dilempar library (body-parser, multer),
 * bukan error domain kita. Tanpa ini semuanya menjadi 500: klien mengira
 * server rusak, dan alarm 5xx berbunyi karena request yang salah.
 *
 * @returns {[number, string, string] | null} [status, code, pesan]
 */
function clientError(error) {
  if (error?.name === 'MulterError') {
    return error.code === 'LIMIT_FILE_SIZE'
      ? [413, 'FILE_TOO_LARGE', 'Ukuran berkas melebihi batas yang diizinkan.']
      : [
          400,
          'VALIDATION_FAILED',
          'Upload tidak valid: kirim satu berkas di field "file".',
          // Tanpa ini nama field yang salah (mis. "file " berspasi) dan berkas
          // ganda menghasilkan pesan yang sama persis.
          [{ field: error.field ?? null, issue: error.code }],
        ];
  }
  if (MALFORMED_MULTIPART.test(error?.message ?? '')) {
    return [400, 'VALIDATION_FAILED', 'Data upload (multipart) rusak atau terpotong.'];
  }

  // body-parser menandai errornya dengan `type` dan `status`.
  if (typeof error?.type !== 'string' || !(error.status >= 400 && error.status < 500)) return null;
  if (error.type === 'entity.parse.failed') {
    return [400, 'VALIDATION_FAILED', 'Body request bukan JSON yang valid.'];
  }
  if (error.status === 413) {
    return [413, 'PAYLOAD_TOO_LARGE', 'Ukuran request melebihi batas yang diizinkan.'];
  }
  return [error.status, 'VALIDATION_FAILED', 'Body request tidak bisa dibaca.'];
}

// eslint-disable-next-line no-unused-vars -- Express mengenali error handler
// dari jumlah argumennya; `next` harus tetap ada meski tidak dipakai.
function errorHandler(error, req, res, next) {
  // Upload yang ditolak (token, field, ukuran) biasanya belum habis dibaca.
  // Menjawab saat itu juga membuat Node tetap memasang timer keep-alive, yang
  // lalu memutus request BERIKUTNYA di koneksi yang sama setelah 6 detik
  // (lewat gateway terlihat sebagai 503). Habiskan body-nya dulu.
  if (req.is?.('multipart/form-data') && !req.readableEnded && !req.destroyed) {
    req.unpipe();
    req.once('end', () => errorHandler(error, req, res, next));
    req.resume();
    return undefined;
  }

  if (error instanceof AppError) {
    const status = STATUS_BY_CODE[error.code] ?? 400;
    return fail(res, status, error.code, error.message, error.details);
  }

  // Tidak dicatat di sini: error body-parser membawa isi body mentah, yang
  // bisa berisi password. Baris log akses sudah mencatat status 4xx-nya.
  const known = clientError(error);
  if (known) return fail(res, ...known);

  // Sisanya tidak terduga. Detailnya hanya masuk log server: pesan error
  // Oracle menyebut nama constraint dan nama tabel, dan stack trace menyebut
  // struktur folder -- keduanya tidak boleh sampai ke klien.
  // Satu kali saja: lewat logger (dengan penyaringnya); console hanya cadangan.
  if (req.log) req.log.error({ err: error }, 'unhandled error');
  else console.error('[unhandled]', error);

  return fail(
    res,
    500,
    'INTERNAL_ERROR',
    'Terjadi kesalahan di server. Silakan coba lagi.'
  );
}

export { errorHandler, notFoundHandler, STATUS_BY_CODE };
