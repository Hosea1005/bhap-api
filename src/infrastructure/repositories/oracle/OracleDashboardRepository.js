'use strict';

const BaseRepository = require('../../database/oracle/BaseRepository');
const { toCamel } = require('../../database/oracle/mapper');
const { DashboardRepository } = require('../../../domain/repositories');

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
   * Angka seluruh platform. Tanpa periode, dijumlahkan dari gry_lap_ringkasan.
   *
   * persen_disetujui tidak boleh dirata-rata antar kota -- kota dengan satu
   * pengajuan akan menimbang sama berat dengan kota berisi seratus. Jadi
   * dihitung ulang dari totalnya, tetap dengan NULLIF supaya hasilnya NULL
   * ketika belum ada satu pun keputusan.
   *
   * @param {{from?: string, to?: string}} [period]
   */
  async summary({ from, to } = {}) {
    const result = from || to ? await this.#summaryForPeriod(from, to) : await this.#summaryAll();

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

  async #summaryAll() {
    return this.#db.read(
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
  }

  /**
   * View-nya tidak menyimpan tanggal, jadi periode dihitung dari tabel. Kedua
   * penjagaan view dipertahankan: data UJI disaring dan pembagian memakai
   * NULLIF. Periode mengacu pada tanggal pengajuan dikirim.
   */
  async #summaryForPeriod(from, to) {
    const where = ["application_number NOT LIKE 'UJI-%'"];
    const binds = {};
    if (from) {
      where.push("submitted_at >= TO_TIMESTAMP(:fromDate, 'YYYY-MM-DD')");
      binds.fromDate = from;
    }
    if (to) {
      // Eksklusif di hari berikutnya supaya hari terakhir ikut penuh.
      where.push("submitted_at < TO_TIMESTAMP(:toDate, 'YYYY-MM-DD') + INTERVAL '1' DAY");
      binds.toDate = to;
    }

    return this.#db.read(
      `SELECT COUNT(*) AS total_applications,
              COUNT(CASE WHEN status = 'SUBMITTED' THEN 1 END) AS submitted,
              COUNT(CASE WHEN status = 'DOCUMENT_VERIFICATION' THEN 1 END) AS document_verification,
              COUNT(CASE WHEN status = 'CREDIT_SCORING' THEN 1 END) AS credit_scoring,
              COUNT(CASE WHEN status = 'UNDER_REVIEW' THEN 1 END) AS under_review,
              COUNT(CASE WHEN status = 'APPROVED' THEN 1 END) AS approved,
              COUNT(CASE WHEN status = 'REJECTED' THEN 1 END) AS rejected,
              ROUND(100 * COUNT(CASE WHEN status = 'APPROVED' THEN 1 END)
                    / NULLIF(COUNT(CASE WHEN status IN ('APPROVED', 'REJECTED') THEN 1 END), 0), 1)
                AS approval_rate,
              ROUND(AVG(CAST(decided_at AS DATE) - CAST(submitted_at AS DATE)), 1)
                AS avg_processing_days,
              SUM(CASE WHEN status = 'APPROVED' THEN loan_amount ELSE 0 END)
                AS total_approved_loan
         FROM gry_applications
        WHERE ${where.join(' AND ')}`,
      binds
    );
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
