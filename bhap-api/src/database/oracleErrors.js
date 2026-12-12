import {
  AppError,
  ConflictError,
  ValidationError,
  BusinessRuleError,
} from '../errors/index.js';

/**
 * Menerjemahkan error Oracle menjadi error domain.
 *
 * Database adalah penjaga terakhir, jadi sebagian pelanggaran memang baru
 * ketahuan di sini. Yang tidak boleh terjadi adalah kode ORA sampai ke klien:
 * pesannya menyebut nama constraint dan nama tabel, yang berarti membocorkan
 * struktur database ke siapa pun yang bisa memicu error.
 *
 * Catatan penting untuk yang membaca kode ini saat menambah fitur: kalau
 * ORA-02290 sering muncul, itu BUKAN alasan menambah entri di sini. Artinya
 * validasi di lapisan API dan constraint di DDL tidak sepakat, dan yang harus
 * diperbaiki adalah validasinya.
 */

const ORA = {
  UNIQUE_VIOLATED: 1, // ORA-00001
  NOT_NULL: 1400, // ORA-01400
  CHECK_VIOLATED: 2290, // ORA-02290
  FK_PARENT_MISSING: 2291, // ORA-02291
  FK_CHILD_EXISTS: 2292, // ORA-02292
  VALUE_TOO_LARGE: 12899, // ORA-12899
  ZERO_DIVIDE: 1476, // ORA-01476
};

/** Nama constraint dari pesan Oracle, misalnya "ALP_DEV.UQ_GRY_APP_USERS_EMAIL". */
function constraintName(message) {
  const match = /\(([^)]+)\)/.exec(message ?? '');
  if (!match) return null;
  const parts = match[1].split('.');
  return (parts.at(-1) ?? '').toUpperCase();
}

/** Pesan khusus untuk constraint yang bisa dipicu pengguna lewat jalur normal. */
const FRIENDLY = Object.freeze({
  UQ_GRY_APP_USERS_EMAIL: 'Email tersebut sudah terdaftar.',
  GRY_UQ_PROPERTY_PRIMARY: 'Properti ini sudah punya foto utama.',
  UQ_GRY_APPLICATIONS_NUMBER: 'Nomor pengajuan tersebut sudah dipakai.',
  CK_GRY_APPLICATIONS_DECIDED:
    'Status keputusan dan tanggal keputusan tidak konsisten.',
  CK_GRY_DOCUMENTS_REASON: 'Dokumen yang ditolak wajib disertai alasan.',
  FK_GRY_PROPERTIES_DEVELOPERS:
    'Developer ini masih memiliki properti, jadi tidak bisa dihapus.',
});

function translateOracleError(error) {
  // Error yang sudah berupa error domain -- misalnya dilempar oleh lapisan di
  // atas lalu melewati sini -- diteruskan apa adanya. Diperiksa lewat kelasnya,
  // bukan lewat `code`: node-oracledb juga mengisi `code` ('ORA-00001').
  if (error instanceof AppError) return error;

  // Sequelize membungkus error node-oracledb (UniqueConstraintError,
  // ForeignKeyConstraintError, DatabaseError, ...): kode ORA ada di .original.
  const source = error?.errorNum ? error : (error?.original ?? error?.parent ?? error);
  const errorNum = source?.errorNum;
  if (!errorNum) return error;

  const name = constraintName(source.message);
  const friendly = name ? FRIENDLY[name] : null;

  switch (errorNum) {
    case ORA.UNIQUE_VIOLATED:
      return new ConflictError('DUPLICATE', friendly ?? 'Data dengan nilai tersebut sudah ada.');

    case ORA.FK_CHILD_EXISTS:
      return new ConflictError(
        'DUPLICATE',
        friendly ?? 'Data ini masih dipakai oleh data lain, jadi tidak bisa dihapus.'
      );

    case ORA.FK_PARENT_MISSING:
      return new ValidationError('Data acuan yang dirujuk tidak ditemukan.');

    case ORA.CHECK_VIOLATED:
      return new BusinessRuleError(friendly ?? 'Nilai yang dikirim melanggar aturan data.');

    case ORA.NOT_NULL:
      return new ValidationError('Ada kolom wajib yang tidak diisi.');

    case ORA.VALUE_TOO_LARGE:
      return new ValidationError('Nilai yang dikirim melebihi panjang kolom.');

    case ORA.ZERO_DIVIDE:
      // Muncul dari view validasi kalau ada kolom pembagi bernilai nol. CHECK
      // > 0 di 01-ddl.sql seharusnya sudah mencegahnya; kalau tetap muncul,
      // ada data lama yang masuk sebelum constraint itu dipasang.
      return new BusinessRuleError('Ada data dengan nilai nol pada kolom yang dipakai sebagai pembagi.');

    default:
      // Sisanya dibiarkan naik sebagai error tak terduga dan ditangani
      // errorHandler sebagai 500, dengan detail hanya masuk log server.
      return error;
  }
}

export { ORA, translateOracleError, constraintName };
