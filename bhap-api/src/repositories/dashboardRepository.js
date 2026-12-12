import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';

/**
 * Agregat dashboard (O1-O4).
 *
 * Disusun langsung dari tabel, dengan dua penjagaan yang sama dengan view
 * gry_lap_ringkasan (05-laporan.sql): data UJI disaring, dan pembagian memakai
 * NULLIF. Rata-rata tidak pernah dihitung dari rata-rata per kota, karena kota
 * berisi satu pengajuan akan ditimbang sama berat dengan kota berisi seratus.
 *
 * Ditulis sebagai SQL (BaseRepository.read -> sequelize.query), bukan query
 * model: agregat seperti KEEP (DENSE_RANK LAST ...), COUNT DISTINCT per menit,
 * dan subquery berlapis di FROM dual tidak bisa dinyatakan lewat model
 * Sequelize tanpa kehilangan kejelasannya.
 */

// Plafon yang disetujui = approved_amount keputusan APPROVE terakhir,
// fallback ke loan_amount untuk keputusan lama yang belum menyimpannya (§7.7).
const APPROVED_AMOUNT = `
  COALESCE((SELECT MAX(v.approved_amount) KEEP (DENSE_RANK LAST ORDER BY v.created_at, v.approvals_id)
              FROM gry_approvals v
             WHERE v.applications_id = a.applications_id
               AND v.action = 'APPROVE'), a.loan_amount)`;

const ACTIVE_STATUSES = `('SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'CREDIT_SCORING', 'UNDER_REVIEW')`;

const num = (value) => Number(value ?? 0);
const numOrNull = (value) => (value === null || value === undefined ? null : Number(value));

class DashboardRepository {
  #db = new BaseRepository();

  /** @param {{from?: string, to?: string, branchesId?: number}} [filter] */
  async summary({ from, to, branchesId } = {}) {
    const where = ["a.application_number NOT LIKE 'UJI-%'"];
    const binds = {};
    if (from) {
      where.push("a.submitted_at >= TO_TIMESTAMP(:fromDate, 'YYYY-MM-DD')");
      binds.fromDate = from;
    }
    if (to) {
      // Eksklusif di hari berikutnya supaya hari terakhir ikut penuh.
      where.push("a.submitted_at < TO_TIMESTAMP(:toDate, 'YYYY-MM-DD') + INTERVAL '1' DAY");
      binds.toDate = to;
    }
    if (branchesId) {
      where.push('a.branches_id = :branchesId');
      binds.branchesId = branchesId;
    }

    const result = await this.#db.read(
      `SELECT COUNT(*) AS total_applications,
              COUNT(CASE WHEN a.status = 'SUBMITTED' THEN 1 END) AS submitted,
              COUNT(CASE WHEN a.status = 'DOCUMENT_VERIFICATION' THEN 1 END) AS document_verification,
              COUNT(CASE WHEN a.status = 'DOCUMENT_REVISION' THEN 1 END) AS document_revision,
              COUNT(CASE WHEN a.status = 'CREDIT_SCORING' THEN 1 END) AS credit_scoring,
              COUNT(CASE WHEN a.status = 'UNDER_REVIEW' THEN 1 END) AS under_review,
              COUNT(CASE WHEN a.status = 'APPROVED' THEN 1 END) AS approved,
              COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END) AS rejected,
              ROUND(100 * COUNT(CASE WHEN a.status = 'APPROVED' THEN 1 END)
                    / NULLIF(COUNT(a.decided_at), 0), 1) AS approval_rate,
              ROUND(AVG(CAST(a.decided_at AS DATE) - CAST(a.submitted_at AS DATE)), 1)
                AS avg_processing_days,
              SUM(CASE WHEN a.status = 'APPROVED' THEN ${APPROVED_AMOUNT} ELSE 0 END)
                AS total_approved_loan
         FROM gry_applications a
        WHERE ${where.join(' AND ')}`,
      binds
    );

    const row = toCamel(result.rows?.[0] ?? {});
    return {
      totalApplications: num(row.totalApplications),
      submitted: num(row.submitted),
      documentVerification: num(row.documentVerification),
      documentRevision: num(row.documentRevision),
      creditScoring: num(row.creditScoring),
      underReview: num(row.underReview),
      approved: num(row.approved),
      rejected: num(row.rejected),
      // null dipertahankan: nol berarti "semua ditolak", null berarti "belum
      // ada yang diputuskan", dan klien menampilkan keduanya berbeda.
      approvalRate: numOrNull(row.approvalRate),
      avgProcessingDays: numOrNull(row.avgProcessingDays),
      totalApprovedLoan: num(row.totalApprovedLoan),
    };
  }

  async byCity() {
    const result = await this.#db.read(
      `SELECT p.city,
              COUNT(*) AS total_applications,
              COUNT(CASE WHEN a.status IN ${ACTIVE_STATUSES} THEN 1 END) AS active_applications,
              COUNT(CASE WHEN a.status = 'APPROVED' THEN 1 END) AS approved,
              COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END) AS rejected,
              SUM(CASE WHEN a.status = 'APPROVED' THEN ${APPROVED_AMOUNT} ELSE 0 END) AS total_approved_loan
         FROM gry_applications a
         JOIN gry_properties p ON p.properties_id = a.properties_id
        WHERE a.application_number NOT LIKE 'UJI-%'
        GROUP BY p.city
        ORDER BY total_applications DESC, p.city ASC`
    );
    return BaseRepository.all(result, (raw) => {
      const row = toCamel(raw);
      return {
        city: row.city,
        totalApplications: num(row.totalApplications),
        activeApplications: num(row.activeApplications),
        approved: num(row.approved),
        rejected: num(row.rejected),
        totalApprovedLoan: num(row.totalApprovedLoan),
      };
    });
  }

  /** Rekap per cabang, termasuk cabang yang belum punya pengajuan. */
  async byBranch() {
    const result = await this.#db.read(
      `SELECT b.branches_id, b.name AS branch_name, b.city,
              (SELECT COUNT(*) FROM gry_app_users u
                WHERE u.branches_id = b.branches_id AND u.role = 'STAFF' AND u.is_active = 1) AS active_staff,
              COUNT(a.applications_id) AS total_applications,
              COUNT(CASE WHEN a.status IN ${ACTIVE_STATUSES} THEN 1 END) AS active_applications,
              COUNT(CASE WHEN a.status = 'APPROVED' THEN 1 END) AS approved,
              COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END) AS rejected,
              NVL(SUM(CASE WHEN a.status = 'APPROVED' THEN ${APPROVED_AMOUNT} END), 0) AS total_approved_loan
         FROM gry_branches b
         LEFT JOIN gry_applications a
           ON a.branches_id = b.branches_id AND a.application_number NOT LIKE 'UJI-%'
        GROUP BY b.branches_id, b.name, b.city
        ORDER BY b.branches_id`
    );
    return BaseRepository.all(result, (raw) => {
      const row = toCamel(raw);
      return {
        branchesId: row.branchesId,
        branchName: row.branchName,
        city: row.city,
        activeStaff: num(row.activeStaff),
        totalApplications: num(row.totalApplications),
        activeApplications: num(row.activeApplications),
        approved: num(row.approved),
        rejected: num(row.rejected),
        totalApprovedLoan: num(row.totalApprovedLoan),
      };
    });
  }

  /**
   * Hitungan hal yang perlu ditindak ADMIN (O3).
   * PARAMETER_CHANGED = perubahan parameter simulasi dalam 7 hari terakhir.
   */
  async attentionCounts() {
    const result = await this.#db.read(
      `SELECT
         (SELECT COUNT(*) FROM gry_properties p
           WHERE p.status <> 'INACTIVE' AND p.name NOT LIKE 'UJI%'
             AND NOT EXISTS (SELECT 1 FROM gry_property_images i WHERE i.properties_id = p.properties_id))
           AS property_no_photo,
         (SELECT COUNT(*) FROM gry_properties p WHERE p.status = 'INACTIVE' AND p.name NOT LIKE 'UJI%')
           AS property_draft,
         (SELECT CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END FROM gry_rates WHERE is_active = 1)
           AS no_active_rate,
         (SELECT COUNT(*) FROM gry_developers
           WHERE is_active = 1 AND pks_valid_until IS NOT NULL AND pks_valid_until < TRUNC(SYSDATE))
           AS pks_expired,
         (SELECT COUNT(DISTINCT TRUNC(changed_at, 'MI')) FROM gry_audit_logs
           WHERE entity_type = 'SIMULATION_PARAMETER' AND changed_at >= SYSTIMESTAMP - INTERVAL '7' DAY)
           AS parameter_changed
       FROM dual`
    );
    const row = toCamel(result.rows?.[0] ?? {});
    return {
      PROPERTY_NO_PHOTO: num(row.propertyNoPhoto),
      PROPERTY_DRAFT: num(row.propertyDraft),
      NO_ACTIVE_RATE: num(row.noActiveRate),
      PKS_EXPIRED: num(row.pksExpired),
      PARAMETER_CHANGED: num(row.parameterChanged),
    };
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

export default DashboardRepository;
