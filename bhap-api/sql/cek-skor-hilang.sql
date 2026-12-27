-- =============================================================================
-- cek-skor-hilang.sql -- Rincian pengajuan yang ditandai "belum punya skor
-- kredit" oleh gry_cek_validasi: status saat ini dan dari status apa ia sampai
-- ke sana. Hanya membaca; tidak termasuk 00-run-all.sql.
--
--   bash scripts/run-sql.sh bhap-api/sql/cek-skor-hilang.sql
-- =============================================================================
SET PAGESIZE 200
SET LINESIZE 200
COLUMN application_number FORMAT A16
COLUMN status FORMAT A16
COLUMN dari_status FORMAT A22
COLUMN pernah_under_review FORMAT A20

SELECT a.application_number,
       a.status,
       (SELECT MAX(h.from_status) KEEP (DENSE_RANK LAST ORDER BY h.changed_at, h.status_history_id)
          FROM gry_status_history h
         WHERE h.applications_id = a.applications_id) AS dari_status,
       CASE WHEN EXISTS (SELECT 1 FROM gry_status_history h
                          WHERE h.applications_id = a.applications_id
                            AND h.to_status = 'UNDER_REVIEW')
            THEN 'YA' ELSE 'TIDAK' END AS pernah_under_review
FROM   gry_applications a
WHERE  a.application_number IN (SELECT data FROM gry_cek_validasi WHERE aturan = 'belum punya skor kredit')
ORDER  BY a.application_number;
