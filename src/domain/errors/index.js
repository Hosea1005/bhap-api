'use strict';

/**
 * Error domain.
 *
 * Lapisan domain dan application melempar error dari sini dan tidak pernah
 * menyentuh HTTP. Penerjemahan ke status code terjadi satu kali di
 * interfaces/http/middlewares/errorHandler.js.
 *
 * Alasannya bukan kerapian: use case yang melempar `res.status(409)` tidak bisa
 * dipakai ulang di luar Express, dan tidak bisa diuji tanpa objek response
 * palsu. Yang dibawa error di sini adalah `code` -- kontrak yang sama dengan
 * yang dibaca klien.
 */

class AppError extends Error {
  /**
   * @param {string} code    kode kontrak, dibaca klien; tidak berubah tanpa kesepakatan
   * @param {string} message teks untuk pengguna; boleh berubah kapan saja
   * @param {object} [details] rincian tambahan, misalnya kesalahan per field
   */
  constructor(code, message, details) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    if (details !== undefined) this.details = details;
    Error.captureStackTrace?.(this, new.target);
  }
}

class ValidationError extends AppError {
  constructor(message = 'Data yang dikirim tidak valid.', details) {
    super('VALIDATION_FAILED', message, details);
  }
}

class UnauthorizedError extends AppError {
  constructor(code = 'TOKEN_INVALID', message = 'Autentikasi gagal.') {
    super(code, message);
  }
}

class ForbiddenError extends AppError {
  constructor(code = 'ROLE_FORBIDDEN', message = 'Anda tidak berhak mengakses sumber daya ini.') {
    super(code, message);
  }
}

/**
 * Dipakai juga ketika data ada tapi bukan milik pemanggil.
 *
 * Mengembalikan 403 di kasus itu akan memberi tahu bahwa nomor pengajuan
 * tersebut ada, sehingga id berurutan bisa ditelusuri untuk memetakan berapa
 * banyak pengajuan yang masuk.
 */
class NotFoundError extends AppError {
  constructor(message = 'Data tidak ditemukan.') {
    super('NOT_FOUND', message);
  }
}

class ConflictError extends AppError {
  constructor(code = 'DUPLICATE', message = 'Data sudah ada.', details) {
    super(code, message, details);
  }
}

class InvalidStateTransitionError extends AppError {
  constructor(from, to) {
    super(
      'INVALID_STATE_TRANSITION',
      `Pengajuan berstatus ${from} tidak bisa berpindah ke ${to}.`,
      { from, to }
    );
  }
}

class DocumentsIncompleteError extends AppError {
  constructor(missing) {
    super(
      'DOCUMENTS_INCOMPLETE',
      'Dokumen wajib belum lengkap terverifikasi.',
      { missing }
    );
  }
}

/**
 * Bentuknya benar, aturan bisnisnya gagal.
 *
 * Dibedakan dari ValidationError supaya klien bisa menampilkannya di tempat
 * berbeda: kesalahan validasi menempel pada field, pelanggaran aturan bisnis
 * menempel pada form secara keseluruhan.
 */
class BusinessRuleError extends AppError {
  constructor(message, details) {
    super('BUSINESS_RULE_VIOLATED', message, details);
  }
}

class FileTooLargeError extends AppError {
  constructor(maxBytes) {
    super('FILE_TOO_LARGE', `Ukuran berkas melebihi batas ${maxBytes} byte.`, { maxBytes });
  }
}

class UnsupportedFileTypeError extends AppError {
  constructor(allowed) {
    super('FILE_TYPE_UNSUPPORTED', 'Jenis berkas tidak didukung.', { allowed });
  }
}

module.exports = {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  InvalidStateTransitionError,
  DocumentsIncompleteError,
  BusinessRuleError,
  FileTooLargeError,
  UnsupportedFileTypeError,
};
