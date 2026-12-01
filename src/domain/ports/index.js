'use strict';

/**
 * Port: kontrak yang dibutuhkan lapisan application, ditulis di domain.
 *
 * Inilah inti aturan dependensi. Use case memanggil `this.applications.findById()`
 * tanpa tahu di baliknya ada Oracle, dan `infrastructure/repositories` yang
 * menyesuaikan diri dengan kontrak ini -- bukan sebaliknya. Konsekuensi yang
 * bisa dirasakan: use case diuji dengan objek tiruan tanpa menyalakan database,
 * dan mengganti Oracle tidak menyentuh satu baris pun di application/ atau
 * domain/.
 *
 * JavaScript tidak punya interface, jadi port ditulis sebagai kelas abstrak.
 * Metode yang belum diimplementasikan melempar error saat dipanggil, sehingga
 * repository yang lupa menambah satu metode gagal keras dan terlihat, bukan
 * mengembalikan undefined yang menjalar jauh dari sumbernya.
 *
 * Seluruh metode bersifat async dan menerima `tx` opsional pada operasi tulis:
 * satu objek transaksi yang dilewatkan use case ketika beberapa tabel harus
 * berubah bersama (lihat UnitOfWork di bawah).
 */

function abstractMethod(className, methodName) {
  throw new Error(
    `${className}.${methodName}() belum diimplementasikan oleh repository ini.`
  );
}

/**
 * Unit of Work: satu transaksi database yang membungkus beberapa penulisan.
 *
 * Dipakai di tempat satu request mengubah beberapa tabel sekaligus -- membuat
 * pengajuan (applications + status_history) dan memutus pengajuan
 * (applications + approvals + status_history). Pola ini sudah dibuktikan di
 * 06-transaksi.sql Skenario A.
 */
class UnitOfWork {
  /**
   * Menjalankan `work(tx)` di dalam satu transaksi. COMMIT bila selesai tanpa
   * error, ROLLBACK bila melempar.
   * @param {(tx: any) => Promise<any>} work
   */
  async run(work) {
    abstractMethod('UnitOfWork', 'run');
  }
}

class UserRepository {
  async findById(id, tx) { abstractMethod('UserRepository', 'findById'); }
  async findByEmail(email) { abstractMethod('UserRepository', 'findByEmail'); }
  async create(user, tx) { abstractMethod('UserRepository', 'create'); }
  async updateProfile(id, patch, tx) { abstractMethod('UserRepository', 'updateProfile'); }
  async updatePassword(id, passwordHash, tx) { abstractMethod('UserRepository', 'updatePassword'); }
  async setActive(id, isActive, tx) { abstractMethod('UserRepository', 'setActive'); }
  async search(filter, page) { abstractMethod('UserRepository', 'search'); }
}

class DeveloperRepository {
  async findById(id, tx) { abstractMethod('DeveloperRepository', 'findById'); }
  async list(page) { abstractMethod('DeveloperRepository', 'list'); }
  async create(data, tx) { abstractMethod('DeveloperRepository', 'create'); }
  async update(id, patch, tx) { abstractMethod('DeveloperRepository', 'update'); }
}

class RateRepository {
  async findById(id, tx) { abstractMethod('RateRepository', 'findById'); }
  async list(filter, page) { abstractMethod('RateRepository', 'list'); }
  async create(data, tx) { abstractMethod('RateRepository', 'create'); }
  async update(id, patch, tx) { abstractMethod('RateRepository', 'update'); }
}

class PropertyRepository {
  async findById(id, tx) { abstractMethod('PropertyRepository', 'findById'); }
  async findDetailById(id) { abstractMethod('PropertyRepository', 'findDetailById'); }
  async search(filter, page) { abstractMethod('PropertyRepository', 'search'); }
  async create(data, tx) { abstractMethod('PropertyRepository', 'create'); }
  async update(id, patch, tx) { abstractMethod('PropertyRepository', 'update'); }
  async setStatus(id, status, tx) { abstractMethod('PropertyRepository', 'setStatus'); }
}

class PropertyImageRepository {
  async findById(id, tx) { abstractMethod('PropertyImageRepository', 'findById'); }
  async listByProperty(propertiesId) { abstractMethod('PropertyImageRepository', 'listByProperty'); }
  async create(data, tx) { abstractMethod('PropertyImageRepository', 'create'); }
  async clearPrimary(propertiesId, tx) { abstractMethod('PropertyImageRepository', 'clearPrimary'); }
  async setPrimary(imageId, tx) { abstractMethod('PropertyImageRepository', 'setPrimary'); }
  async remove(imageId, tx) { abstractMethod('PropertyImageRepository', 'remove'); }
}

class SimulationRepository {
  async create(data, tx) { abstractMethod('SimulationRepository', 'create'); }
  async listByUser(appUsersId, filter, page) { abstractMethod('SimulationRepository', 'listByUser'); }
  async remove(id, appUsersId, tx) { abstractMethod('SimulationRepository', 'remove'); }
}

class ApplicationRepository {
  async findById(id, tx) { abstractMethod('ApplicationRepository', 'findById'); }
  async findDetailById(id) { abstractMethod('ApplicationRepository', 'findDetailById'); }
  async search(filter, page) { abstractMethod('ApplicationRepository', 'search'); }
  async nextApplicationNumber(tx) { abstractMethod('ApplicationRepository', 'nextApplicationNumber'); }
  async create(data, tx) { abstractMethod('ApplicationRepository', 'create'); }
  /**
   * UPDATE bersyarat: hanya berpindah bila status saat ini masih `expectedFrom`.
   * Mengembalikan jumlah baris terpengaruh. Nol berarti ada yang mendahului,
   * dan pemanggil wajib membatalkan transaksi -- bukan melanjutkan ke langkah
   * berikutnya.
   */
  async transitionStatus(id, expectedFrom, to, decidedAt, tx) {
    abstractMethod('ApplicationRepository', 'transitionStatus');
  }
}

class DocumentRepository {
  async findById(id, tx) { abstractMethod('DocumentRepository', 'findById'); }
  async listByApplication(applicationsId) { abstractMethod('DocumentRepository', 'listByApplication'); }
  async create(data, tx) { abstractMethod('DocumentRepository', 'create'); }
  async verify(id, patch, tx) { abstractMethod('DocumentRepository', 'verify'); }
  /** Jenis dokumen berbeda yang sudah berstatus VERIFIED pada satu pengajuan. */
  async verifiedTypes(applicationsId, tx) { abstractMethod('DocumentRepository', 'verifiedTypes'); }
}

class ScoreRepository {
  async create(data, tx) { abstractMethod('ScoreRepository', 'create'); }
  async findLatestByApplication(applicationsId) { abstractMethod('ScoreRepository', 'findLatestByApplication'); }
}

class StatusHistoryRepository {
  async create(data, tx) { abstractMethod('StatusHistoryRepository', 'create'); }
  async listByApplication(applicationsId) { abstractMethod('StatusHistoryRepository', 'listByApplication'); }
}

class ApprovalRepository {
  async create(data, tx) { abstractMethod('ApprovalRepository', 'create'); }
  async listByApplication(applicationsId) { abstractMethod('ApprovalRepository', 'listByApplication'); }
}

/** Membaca view laporan di 05-laporan.sql, bukan menyusun agregat sendiri. */
class DashboardRepository {
  async summary() { abstractMethod('DashboardRepository', 'summary'); }
  async byCity() { abstractMethod('DashboardRepository', 'byCity'); }
  async pipeline() { abstractMethod('DashboardRepository', 'pipeline'); }
  async ping() { abstractMethod('DashboardRepository', 'ping'); }
}

/** Hashing password. Use case tidak pernah tahu bcrypt atau argon dipakai. */
class PasswordHasher {
  async hash(plain) { abstractMethod('PasswordHasher', 'hash'); }
  async compare(plain, hash) { abstractMethod('PasswordHasher', 'compare'); }
}

class TokenService {
  issueAccessToken(user) { abstractMethod('TokenService', 'issueAccessToken'); }
  issueRefreshToken(user) { abstractMethod('TokenService', 'issueRefreshToken'); }
  verifyAccessToken(token) { abstractMethod('TokenService', 'verifyAccessToken'); }
  verifyRefreshToken(token) { abstractMethod('TokenService', 'verifyRefreshToken'); }
}

/** Penyimpanan berkas. Path yang dikembalikan adalah kunci internal, bukan URL. */
class FileStorage {
  async save(buffer, meta) { abstractMethod('FileStorage', 'save'); }
  async readStream(storageKey) { abstractMethod('FileStorage', 'readStream'); }
  async remove(storageKey) { abstractMethod('FileStorage', 'remove'); }
}

module.exports = {
  UnitOfWork,
  UserRepository,
  DeveloperRepository,
  RateRepository,
  PropertyRepository,
  PropertyImageRepository,
  SimulationRepository,
  ApplicationRepository,
  DocumentRepository,
  ScoreRepository,
  StatusHistoryRepository,
  ApprovalRepository,
  DashboardRepository,
  PasswordHasher,
  TokenService,
  FileStorage,
};
