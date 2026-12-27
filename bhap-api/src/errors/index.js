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
  constructor(message = 'Ada isian yang belum sesuai. Periksa lagi lalu coba kirim.', details) {
    super('VALIDATION_FAILED', message, details);
  }
}

class UnauthorizedError extends AppError {
  constructor(code = 'TOKEN_INVALID', message = 'Sesi kamu berakhir. Silakan masuk lagi.') {
    super(code, message);
  }
}

class ForbiddenError extends AppError {
  constructor(code = 'ROLE_FORBIDDEN', message = 'Peranmu tidak berhak melakukan aksi ini.') {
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
  constructor(message = 'Data tidak ditemukan atau sudah dihapus.') {
    super('NOT_FOUND', message);
  }
}

class ConflictError extends AppError {
  constructor(code = 'DUPLICATE', message = 'Data yang sama sudah ada.', details) {
    super(code, message, details);
  }
}

class InvalidStateTransitionError extends AppError {
  constructor(from, to, message = 'Status pengajuan sudah berubah. Muat ulang halaman untuk melihat status terbaru.') {
    super('INVALID_STATE_TRANSITION', message, { from, to });
  }
}

/**
 * L3: pemutus adalah orang yang memberi rekomendasi analis terakhir. Dicek
 * dari id pengguna, bukan role, karena Admin bisa mengubah role seseorang di
 * tengah proses (35 §3). 403.
 */
class SameReviewerError extends AppError {
  constructor(message = 'Kamu yang merekomendasikan pengajuan ini, jadi keputusannya harus diambil pemutus lain.') {
    super('SAME_REVIEWER', message);
  }
}

class DocumentsIncompleteError extends AppError {
  constructor(missing) {
    super(
      'DOCUMENTS_INCOMPLETE',
      'Dokumen yang diminta belum lengkap. Unggah semua dokumen dulu.',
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
  constructor(message = 'Pengajuan belum memenuhi syarat.', details) {
    super('BUSINESS_RULE_VIOLATED', message, details);
  }
}

class FileTooLargeError extends AppError {
  constructor(maxBytes) {
    const mb = Math.round((maxBytes / 1_048_576) * 10) / 10;
    super('FILE_TOO_LARGE', `Ukuran file maksimal ${mb} MB.`, { maxBytes });
  }
}

class UnsupportedFileTypeError extends AppError {
  constructor(allowed) {
    super('FILE_TYPE_UNSUPPORTED', 'Format file belum didukung. Pakai PDF, JPG, atau PNG.', { allowed });
  }
}

const FILE_CONTENT_MESSAGES = Object.freeze({
  CORRUPTED: 'File rusak atau tidak lengkap. Simpan ulang lalu unggah lagi.',
  IMAGE_TOO_SMALL: 'Resolusi gambar terlalu kecil. Unggah gambar yang lebih besar dan jelas.',
  UNREADABLE: 'Isi dokumen tidak terbaca. Foto ulang dengan terang, fokus, dan seluruh dokumen terlihat.',
  DOCUMENT_MISMATCH: 'Isi file tidak sesuai dengan jenis dokumen yang dipilih. Periksa lagi file yang kamu unggah.',
});

/** Format berkas benar, isinya tidak layak. details.reason = kunci pesan di atas. */
class FileContentInvalidError extends AppError {
  constructor(reason, details) {
    super('FILE_CONTENT_INVALID', FILE_CONTENT_MESSAGES[reason], { field: 'file', reason, ...details });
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

/** C1 belum diberikan: nasabah belum setuju berbagi data wondr. */
class ConsentRequiredError extends AppError {
  constructor() {
    super('CONSENT_REQUIRED', 'Berikan persetujuan berbagi data wondr dulu sebelum mengajukan KPR.');
  }
}

class ActiveApplicationExistsError extends AppError {
  constructor(applicationsId) {
    super(
      'ACTIVE_APPLICATION_EXISTS',
      'Kamu masih punya pengajuan yang sedang berjalan. Selesaikan dulu sebelum mengajukan lagi.',
      applicationsId ? { applicationsId } : undefined
    );
  }
}

/** A1: kuota unit properti sudah habis (unitsRemaining = 0). */
class UnitQuotaExhaustedError extends AppError {
  constructor(details) {
    super('UNIT_QUOTA_EXHAUSTED', 'Unit properti ini sudah habis terjual.', details);
  }
}

/**
 * B1: konfirmasi wondr untuk POST /applications.
 *
 *   CONFIRMATION_REQUIRED      confirmationId wajib (REQUIRE_APPLICATION_CONFIRMATION=true) tapi tidak dikirim
 *   CONFIRMATION_NOT_APPROVED  confirmationId dikirim tapi tidak bisa dipakai;
 *                              details.status = NOT_FOUND | PENDING | EXPIRED | DECLINED | USED
 */
class ConfirmationRequiredError extends AppError {
  constructor() {
    super('CONFIRMATION_REQUIRED', 'Konfirmasi pengajuan di wondr dulu sebelum mengirim pengajuan.');
  }
}

const CONFIRMATION_MESSAGES = Object.freeze({
  NOT_FOUND: 'Konfirmasi wondr tidak ditemukan. Minta konfirmasi baru.',
  PENDING: 'Konfirmasi wondr belum disetujui.',
  EXPIRED: 'Konfirmasi wondr sudah kedaluwarsa. Minta konfirmasi baru.',
  DECLINED: 'Konfirmasi wondr ditolak.',
  USED: 'Konfirmasi wondr ini sudah dipakai untuk pengajuan lain. Minta konfirmasi baru.',
});

class ConfirmationNotApprovedError extends AppError {
  constructor(status) {
    super('CONFIRMATION_NOT_APPROVED', CONFIRMATION_MESSAGES[status] ?? CONFIRMATION_MESSAGES.NOT_FOUND, {
      field: 'confirmationId',
      status,
    });
  }
}

class ServiceUnavailableError extends AppError {
  constructor(message = 'Layanan sedang tidak tersedia. Coba lagi beberapa saat lagi.') {
    super('SERVICE_UNAVAILABLE', message);
  }
}

export {
  AppError,
  ConsentRequiredError,
  ActiveApplicationExistsError,
  UnitQuotaExhaustedError,
  ConfirmationRequiredError,
  ConfirmationNotApprovedError,
  ServiceUnavailableError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  InvalidStateTransitionError,
  SameReviewerError,
  DocumentsIncompleteError,
  BusinessRuleError,
  FileTooLargeError,
  UnsupportedFileTypeError,
  FileContentInvalidError,
  AiUnavailableError,
  IdentityVerificationUnavailableError,
  CreditBureauUnavailableError,
};
