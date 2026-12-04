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

// eslint-disable-next-line no-unused-vars -- Express mengenali error handler
// dari jumlah argumennya; `next` harus tetap ada meski tidak dipakai.
function errorHandler(error, req, res, next) {
  if (error instanceof AppError) {
    const status = STATUS_BY_CODE[error.code] ?? 400;
    return fail(res, status, error.code, error.message, error.details);
  }

  // Multer melaporkan berkas terlalu besar lewat kode miliknya sendiri.
  if (error?.code === 'LIMIT_FILE_SIZE') {
    return fail(res, 413, 'FILE_TOO_LARGE', 'Ukuran berkas melebihi batas yang diizinkan.');
  }

  // Body JSON yang rusak dilempar express.json sebagai SyntaxError.
  if (error instanceof SyntaxError && 'body' in error) {
    return fail(res, 400, 'VALIDATION_FAILED', 'Body request bukan JSON yang valid.');
  }

  // Sisanya tidak terduga. Detailnya hanya masuk log server: pesan error
  // Oracle menyebut nama constraint dan nama tabel, dan stack trace menyebut
  // struktur folder -- keduanya tidak boleh sampai ke klien.
  req.log?.error?.(error) ?? console.error('[unhandled]', error);

  return fail(
    res,
    500,
    'INTERNAL_ERROR',
    'Terjadi kesalahan di server. Silakan coba lagi.'
  );
}

export { errorHandler, notFoundHandler, STATUS_BY_CODE };
