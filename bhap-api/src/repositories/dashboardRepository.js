import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';
import { APPROVED_STATUSES, UNDECIDED_STATUSES } from '../constants.js';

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

// Plafon yang disetujui = approved_amount keputusan APPROVE terakhir yang
// berplafon, fallback ke loan_amount untuk keputusan lama yang belum
// menyimpannya (§7.7). Rekomendasi analis (STAFF + APPROVE, alur baru) tidak
// berplafon, jadi tidak pernah terpilih.
const APPROVED_AMOUNT = `
  COALESCE((SELECT MAX(v.approved_amount) KEEP (DENSE_RANK LAST ORDER BY v.created_at, v.approvals_id)
              FROM gry_approvals v
             WHERE v.applications_id = a.applications_id
               AND v.action = 'APPROVE'
               AND v.approved_amount IS NOT NULL), a.loan_amount)`;

const inList = (statuses) => `(${statuses.map((s) => `'${s}'`).join(', ')})`;
// "Belum diputus", termasuk PENDING_APPROVAL (35 §2).
const ACTIVE_STATUSES = inList(UNDECIDED_STATUSES);
// "Sudah disetujui": APPROVED, AKAD_SCHEDULED, COMPLETED.
const APPROVED_IN = inList(APPROVED_STATUSES);

/**
 * Batas cabang (35 §6). undefined = semua cabang (ADMIN); null = petugas
 * tanpa cabang, tidak ada baris; angka = satu cabang.
 */
function branchCondition(branchesId, column, binds) {
  if (branchesId === undefined) return null;
  if (branchesId === null) return '1 = 0';
  binds.branchesId = branchesId;
  return `${column} = :branchesId`;
}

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
    const branch = branchCondition(branchesId, 'a.branches_id', binds);
    if (branch) where.push(branch);

    const result = await this.#db.read(
      `SELECT COUNT(*) AS total_applications,
              COUNT(CASE WHEN a.status = 'SUBMITTED' THEN 1 END) AS submitted,
              COUNT(CASE WHEN a.status = 'DOCUMENT_VERIFICATION' THEN 1 END) AS document_verification,
              COUNT(CASE WHEN a.status = 'DOCUMENT_REVISION' THEN 1 END) AS document_revision,
              COUNT(CASE WHEN a.status = 'CREDIT_SCORING' THEN 1 END) AS credit_scoring,
              COUNT(CASE WHEN a.status = 'UNDER_REVIEW' THEN 1 END) AS under_review,
              COUNT(CASE WHEN a.status = 'PENDING_APPROVAL' THEN 1 END) AS pending_approval,
              COUNT(CASE WHEN a.status IN ${ACTIVE_STATUSES} AND a.status <> 'PENDING_APPROVAL'
                          AND a.approver_revision_count > 0 THEN 1 END) AS returned_by_approver,
              COUNT(CASE WHEN a.status IN ${APPROVED_IN} THEN 1 END) AS approved,
              COUNT(CASE WHEN a.status = 'AKAD_SCHEDULED' THEN 1 END) AS akad_scheduled,
              COUNT(CASE WHEN a.status = 'COMPLETED' THEN 1 END) AS completed,
              COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END) AS rejected,
              ROUND(100 * COUNT(CASE WHEN a.status IN ${APPROVED_IN} THEN 1 END)
                    / NULLIF(COUNT(a.decided_at), 0), 1) AS approval_rate,
              ROUND(AVG(CAST(a.decided_at AS DATE) - CAST(a.submitted_at AS DATE)), 1)
                AS avg_processing_days,
              SUM(CASE WHEN a.status IN ${APPROVED_IN} THEN ${APPROVED_AMOUNT} ELSE 0 END)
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
      pendingApproval: num(row.pendingApproval),
      // Belum diputus, pernah dikembalikan pemutus, dan sedang tidak di tangan pemutus.
      returnedByApprover: num(row.returnedByApprover),
      // Mencakup akadScheduled dan completed.
      approved: num(row.approved),
      akadScheduled: num(row.akadScheduled),
      completed: num(row.completed),
      rejected: num(row.rejected),
      // null dipertahankan: nol berarti "semua ditolak", null berarti "belum
      // ada yang diputuskan", dan klien menampilkan keduanya berbeda.
      approvalRate: numOrNull(row.approvalRate),
      avgProcessingDays: numOrNull(row.avgProcessingDays),
      totalApprovedLoan: num(row.totalApprovedLoan),
    };
  }

  /** @param {{branchesId?: number|null}} [scope] lihat branchCondition */
  async byCity({ branchesId } = {}) {
    const binds = {};
    const branch = branchCondition(branchesId, 'a.branches_id', binds);
    const result = await this.#db.read(
      `SELECT p.city,
              COUNT(*) AS total_applications,
              COUNT(CASE WHEN a.status IN ${ACTIVE_STATUSES} THEN 1 END) AS active_applications,
              COUNT(CASE WHEN a.status IN ${APPROVED_IN} THEN 1 END) AS approved,
              COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END) AS rejected,
              SUM(CASE WHEN a.status IN ${APPROVED_IN} THEN ${APPROVED_AMOUNT} ELSE 0 END) AS total_approved_loan
         FROM gry_applications a
         JOIN gry_properties p ON p.properties_id = a.properties_id
        WHERE a.application_number NOT LIKE 'UJI-%'${branch ? ` AND ${branch}` : ''}
        GROUP BY p.city
        ORDER BY total_applications DESC, p.city ASC`,
      binds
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

  /**
   * Rekap per cabang, termasuk cabang yang belum punya pengajuan.
   * @param {{branchesId?: number|null}} [scope] lihat branchCondition
   */
  async byBranch({ branchesId } = {}) {
    const binds = {};
    const branch = branchCondition(branchesId, 'b.branches_id', binds);
    const result = await this.#db.read(
      `SELECT b.branches_id, b.name AS branch_name, b.city,
              (SELECT COUNT(*) FROM gry_app_users u
                WHERE u.branches_id = b.branches_id AND u.role = 'STAFF' AND u.is_active = 1) AS active_staff,
              COUNT(a.applications_id) AS total_applications,
              COUNT(CASE WHEN a.status IN ${ACTIVE_STATUSES} THEN 1 END) AS active_applications,
              COUNT(CASE WHEN a.status IN ${APPROVED_IN} THEN 1 END) AS approved,
              COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END) AS rejected,
              NVL(SUM(CASE WHEN a.status IN ${APPROVED_IN} THEN ${APPROVED_AMOUNT} END), 0) AS total_approved_loan
         FROM gry_branches b
         LEFT JOIN gry_applications a
           ON a.branches_id = b.branches_id AND a.application_number NOT LIKE 'UJI-%'
        ${branch ? `WHERE ${branch}` : ''}
        GROUP BY b.branches_id, b.name, b.city
        ORDER BY b.branches_id`,
      binds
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
           AS parameter_changed,
         (SELECT COUNT(*) FROM gry_branches b
           WHERE b.is_active = 1
             AND NOT EXISTS (SELECT 1 FROM gry_app_users u
                              WHERE u.branches_id = b.branches_id AND u.role = 'APPROVER' AND u.is_active = 1))
           AS no_active_approver,
         (SELECT COUNT(*) FROM gry_branches b
           WHERE b.is_active = 1
             AND NOT EXISTS (SELECT 1 FROM gry_app_users u
                              WHERE u.branches_id = b.branches_id AND u.role = 'CREDIT_ADMIN' AND u.is_active = 1))
           AS no_active_credit_admin
       FROM dual`
    );
    const row = toCamel(result.rows?.[0] ?? {});
    return {
      PROPERTY_NO_PHOTO: num(row.propertyNoPhoto),
      PROPERTY_DRAFT: num(row.propertyDraft),
      NO_ACTIVE_RATE: num(row.noActiveRate),
      PKS_EXPIRED: num(row.pksExpired),
      PARAMETER_CHANGED: num(row.parameterChanged),
      NO_ACTIVE_APPROVER: num(row.noActiveApprover),
      NO_ACTIVE_CREDIT_ADMIN: num(row.noActiveCreditAdmin),
    };
  }

  /**
   * Jumlah pengajuan per status beserta rata-rata umurnya dalam hari.
   * @param {{branchesId?: number|null}} [filter] lihat branchCondition
   */
  async pipeline({ branchesId } = {}) {
    const where = ["application_number NOT LIKE 'UJI-%'"];
    const binds = {};
    const branch = branchCondition(branchesId, 'branches_id', binds);
    if (branch) where.push(branch);
    const result = await this.#db.read(
      `SELECT status,
              COUNT(*) AS jumlah,
              ROUND(AVG(CAST(SYSTIMESTAMP AS DATE) - CAST(submitted_at AS DATE)), 1)
                AS rata_umur_hari
         FROM gry_applications
        WHERE ${where.join(' AND ')}
        GROUP BY status
        ORDER BY jumlah DESC, status ASC`,
      binds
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
