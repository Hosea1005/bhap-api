'use strict';

const BaseRepository = require('../database/BaseRepository');
const { toCamel } = require('../database/mapper');
const { DashboardRepository } = require('../../domain/ports');

/**
 * Dashboard membaca view di 05-laporan.sql, bukan menyusun agregat sendiri.
 *
 * Alasannya praktis: gry_lap_ringkasan sudah menyaring data UJI dan sudah
 * menangani pembagian nol dengan NULLIF. Menghitung ulang di JavaScript berarti
 * menulis ulang kedua penjagaan itu, dan yang lupa ditulis ulang adalah yang
 * meledak saat belum ada pengajuan yang diputuskan.
 */
class OracleDashboardRepository extends DashboardRepository {
  #db = new BaseRepository();

  /**
   * Angka seluruh platform, dijumlahkan dari gry_lap_ringkasan.
   *
   * persen_disetujui tidak boleh dirata-rata antar kota -- kota dengan satu
   * pengajuan akan menimbang sama berat dengan kota berisi seratus. Jadi
   * dihitung ulang dari totalnya, tetap dengan NULLIF supaya hasilnya NULL
   * ketika belum ada satu pun keputusan.
   */
  async summary() {
    const result = await this.#db.read(
      `SELECT SUM(jumlah_pengajuan)        AS total_applications,
              SUM(submitted)               AS submitted,
              SUM(verifikasi_dokumen)      AS document_verification,
              SUM(credit_scoring)          AS credit_scoring,
              SUM(under_review)            AS under_review,
              SUM(approved)                AS approved,
              SUM(rejected)                AS rejected,
              ROUND(100 * SUM(approved)
                    / NULLIF(SUM(approved) + SUM(rejected), 0), 1) AS approval_rate,
              ROUND(AVG(rata_hari_proses), 1) AS avg_processing_days,
              SUM(pinjaman_disetujui)      AS total_approved_loan
         FROM gry_lap_ringkasan`
    );

    const row = toCamel(result.rows?.[0] ?? {});
    return {
      totalApplications: Number(row.totalApplications ?? 0),
      submitted: Number(row.submitted ?? 0),
      documentVerification: Number(row.documentVerification ?? 0),
      creditScoring: Number(row.creditScoring ?? 0),
      underReview: Number(row.underReview ?? 0),
      approved: Number(row.approved ?? 0),
      rejected: Number(row.rejected ?? 0),
      // NULL dipertahankan apa adanya, tidak diubah menjadi 0. Nol berarti
      // "semua ditolak", null berarti "belum ada yang diputuskan", dan klien
      // harus menampilkan keduanya berbeda.
      approvalRate: row.approvalRate ?? null,
      avgProcessingDays: row.avgProcessingDays ?? null,
      totalApprovedLoan: Number(row.totalApprovedLoan ?? 0),
    };
  }

  async byCity() {
    const result = await this.#db.read(
      `SELECT kota, jumlah_pengajuan, submitted, verifikasi_dokumen,
              credit_scoring, under_review, approved, rejected,
              persen_disetujui, rata_hari_proses, pinjaman_disetujui
         FROM gry_lap_ringkasan
        ORDER BY jumlah_pengajuan DESC, kota ASC`
    );
    return BaseRepository.all(result, toCamel);
  }

  /** Jumlah pengajuan per status beserta rata-rata umurnya dalam hari. */
  async pipeline() {
    const result = await this.#db.read(
      `SELECT status,
              COUNT(*) AS jumlah,
              ROUND(AVG(CAST(SYSTIMESTAMP AS DATE) - CAST(submitted_at AS DATE)), 1)
                AS rata_umur_hari
         FROM gry_applications
        WHERE application_number NOT LIKE 'UJI-%'
        GROUP BY status
        ORDER BY jumlah DESC, status ASC`
    );
    return BaseRepository.all(result, toCamel);
  }

  /** Dipakai GET /health untuk membuktikan koneksi database benar-benar hidup. */
  async ping() {
    const started = Date.now();
    await this.#db.read('SELECT 1 AS ok FROM dual');
    return { responseMs: Date.now() - started };
  }
}

module.exports = OracleDashboardRepository;
