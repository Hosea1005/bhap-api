/**
 * Error domain.
 *
 * Service dan logika bisnis melempar error dari sini dan tidak pernah
 * menyentuh HTTP. Penerjemahan ke status code terjadi satu kali di
 * middlewares/errorHandler.js.
 *
 * Alasannya bukan kerapian: service yang melempar `res.status(409)` tidak bisa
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

/**
 * GEMINI_API_KEY belum diisi, atau model AI gagal dipanggil/dibaca
 * hasilnya. Dipetakan ke 503, bukan 500: ini kegagalan layanan pihak ketiga
 * yang opsional, bukan bug di server ini -- staf tetap bisa memverifikasi
 * dokumen secara manual seperti biasa.
 */
class AiUnavailableError extends AppError {
  constructor(message = 'Asisten dokumen AI belum dikonfigurasi atau sedang tidak bisa diakses.') {
    super('AI_UNAVAILABLE', message);
  }
}

/**
 * Penyedia verifikasi NIK (Dukcapil lewat vendor e-KYC berlisensi) belum
 * dikonfigurasi, atau panggilannya gagal. 503 karena ini layanan pihak
 * ketiga opsional -- staf tetap bisa memverifikasi dokumen secara manual
 * seperti biasa kalau ini tidak tersedia. Lihat README bagian "Verifikasi
 * identitas (Dukcapil)" untuk kenapa ini tidak sekadar isi API key seperti
 * Gemini -- perlu kontrak dengan vendor e-KYC berlisensi.
 */
class IdentityVerificationUnavailableError extends AppError {
  constructor(
    message = 'Layanan verifikasi identitas (Dukcapil) belum dikonfigurasi atau sedang tidak bisa diakses.'
  ) {
    super('IDENTITY_VERIFICATION_UNAVAILABLE', message);
  }
}

/**
 * Penyedia biro kredit (SLIK OJK lewat jalur resmi sebagai Pelapor LJK, atau
 * biro kredit berlisensi lain seperti Pefindo) belum dikonfigurasi, atau
 * panggilannya gagal. 503 karena opsional -- proses scoring & keputusan inti
 * tetap jalan tanpa ini. Lihat README bagian "Cek riwayat kredit (SLIK/biro
 * kredit)" -- akses SLIK langsung mensyaratkan status Pelapor terdaftar OJK,
 * bukan sekadar API key seperti Gemini/Supabase.
 */
class CreditBureauUnavailableError extends AppError {
  constructor(
    message = 'Layanan cek riwayat kredit belum dikonfigurasi atau sedang tidak bisa diakses.'
  ) {
    super('CREDIT_BUREAU_UNAVAILABLE', message);
  }
}

export {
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
  AiUnavailableError,
  IdentityVerificationUnavailableError,
  CreditBureauUnavailableError,
};
