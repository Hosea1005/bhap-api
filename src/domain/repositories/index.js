'use strict';

/**
 * Kontrak repository: akses data yang dibutuhkan lapisan application, ditulis di domain.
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
 * berubah bersama (lihat application/ports/UnitOfWork.js).
 */

const UserRepository = require('./UserRepository');
const DeveloperRepository = require('./DeveloperRepository');
const RateRepository = require('./RateRepository');
const PropertyRepository = require('./PropertyRepository');
const PropertyImageRepository = require('./PropertyImageRepository');
const SimulationRepository = require('./SimulationRepository');
const ApplicationRepository = require('./ApplicationRepository');
const DocumentRepository = require('./DocumentRepository');
const ScoreRepository = require('./ScoreRepository');
const StatusHistoryRepository = require('./StatusHistoryRepository');
const ApprovalRepository = require('./ApprovalRepository');
const DashboardRepository = require('./DashboardRepository');

module.exports = {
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
};
