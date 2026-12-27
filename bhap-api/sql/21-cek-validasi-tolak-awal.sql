-- =============================================================================
-- 21-cek-validasi-tolak-awal.sql -- Perbaikan aturan 5 di gry_cek_validasi.
--
-- Versi 20 menandai pengajuan yang ditolak lebih awal (sebelum skor kredit)
-- sebagai "belum punya skor kredit", padahal alur itu sah. View dibuat ulang
-- utuh; hanya aturan 5 yang berubah. Tidak mengubah data, aman diulang.
--
--   bash scripts/run-sql.sh bhap-api/sql/21-cek-validasi-tolak-awal.sql
-- =============================================================================

CREATE OR REPLACE VIEW gry_cek_validasi AS
-- 1. Pinjaman = harga x (1 - DP)
SELECT 'pinjaman tidak sesuai harga dan DP' AS aturan, a.application_number AS data
FROM   gry_applications a
WHERE  ABS(a.loan_amount - a.property_price_snapshot * (1 - a.dp_percentage / 100)) > 1
UNION ALL
-- 2. Cicilan = rumus anuitas (toleransi Rp1 untuk pembulatan)
SELECT 'cicilan tidak sesuai rumus anuitas', a.application_number
FROM   gry_applications a
WHERE  ABS(a.monthly_installment
           - a.loan_amount * (a.interest_rate_snapshot / 1200)
             / (1 - POWER(1 + a.interest_rate_snapshot / 1200, -a.tenor_months))) > 1
UNION ALL
-- 3. Tenor berada dalam rentang produk bunga yang dipilih
SELECT 'tenor di luar rentang produk bunga', a.application_number
FROM   gry_applications a
JOIN   gry_rates r ON r.rates_id = a.rates_id
WHERE  a.tenor_months NOT BETWEEN r.min_tenor_months AND r.max_tenor_months
UNION ALL
-- 4. Lolos verifikasi hanya bila keempat dokumen wajib versi terbaru VERIFIED
SELECT 'dokumen wajib belum lengkap terverifikasi', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('CREDIT_SCORING', 'UNDER_REVIEW', 'PENDING_APPROVAL',
                    'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    (SELECT COUNT(DISTINCT d.doc_type)
        FROM   gry_documents d
        WHERE  d.applications_id = a.applications_id
        AND    d.doc_type IN ('KTP', 'NPWP', 'SLIP_GAJI', 'REKENING_KORAN')
        AND    d.is_latest = 1
        AND    d.verification_status = 'VERIFIED') < 4
UNION ALL
-- 5. Sesudah tahap scoring, skor harus ada. Pengajuan REJECTED hanya dihitung
--    bila pernah sampai UNDER_REVIEW: analis boleh menolak lebih awal (L1
--    REJECT saat SUBMITTED, DOCUMENT_VERIFICATION, DOCUMENT_REVISION), sebelum
--    ada skor.
SELECT 'belum punya skor kredit', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('UNDER_REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED',
                    'COMPLETED', 'REJECTED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    NOT EXISTS (SELECT 1 FROM gry_scores s WHERE s.applications_id = a.applications_id)
AND    (a.status <> 'REJECTED'
        OR EXISTS (SELECT 1 FROM gry_status_history h
                   WHERE  h.applications_id = a.applications_id
                   AND    h.to_status = 'UNDER_REVIEW'))
UNION ALL
-- 6. Keputusan harus didukung catatan keputusan yang sesuai. Disetujui: APPROVE
--    dari pemutus, atau APPROVE dari analis untuk data alur lama. Menunggu
--    pemutus: ada rekomendasi APPROVE dari analis.
SELECT 'keputusan tidak tercatat', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    NOT EXISTS (SELECT 1 FROM gry_approvals v
                   WHERE  v.applications_id = a.applications_id
                   AND    v.action = DECODE(a.status, 'REJECTED', 'REJECT', 'APPROVE')
                   AND    (a.status <> 'PENDING_APPROVAL' OR v.actor_role = 'STAFF'))
UNION ALL
-- 7. Riwayat status terakhir sama dengan status pengajuan
SELECT 'riwayat status tidak sinkron', a.application_number
FROM   gry_applications a
WHERE  a.application_number NOT LIKE 'UJI-%'
AND    NVL((SELECT MAX(h.to_status) KEEP (DENSE_RANK LAST ORDER BY h.changed_at, h.status_history_id)
            FROM   gry_status_history h
            WHERE  h.applications_id = a.applications_id), '-') <> a.status
UNION ALL
-- 8. Pemohon harus ber-role NASABAH
SELECT 'pemohon bukan nasabah', a.application_number
FROM   gry_applications a
JOIN   gry_app_users u ON u.app_users_id = a.app_users_id
WHERE  u.role <> 'NASABAH'
UNION ALL
-- 9. Verifikator dokumen harus STAFF; pemberi keputusan harus ber-role sesuai
--    actor_role barisnya (email terenkripsi, jadi yang ditampilkan id user).
SELECT 'verifikator atau pemutus tidak sesuai role', 'app_users_id ' || u.app_users_id
FROM   gry_app_users u
WHERE  (u.role <> 'STAFF'
        AND EXISTS (SELECT 1 FROM gry_documents d WHERE d.verified_by = u.app_users_id))
OR     EXISTS (SELECT 1 FROM gry_approvals v
               WHERE  v.reviewer_id = u.app_users_id
               AND    v.actor_role <> u.role)
UNION ALL
-- 10. Analis pemberi rekomendasi dan pemutus yang menyetujui orang yang sama
--     (seharusnya dicegah SAME_REVIEWER). Dibandingkan dengan rekomendasi
--     analis terakhir sebelum keputusan pemutus.
SELECT 'analis dan pemutus orang yang sama', a.application_number
FROM   gry_applications a
JOIN   gry_approvals v ON v.applications_id = a.applications_id
WHERE  v.actor_role = 'APPROVER'
AND    a.application_number NOT LIKE 'UJI-%'
AND    v.reviewer_id = (SELECT MAX(s.reviewer_id) KEEP (DENSE_RANK LAST ORDER BY s.created_at, s.approvals_id)
                        FROM   gry_approvals s
                        WHERE  s.applications_id = v.applications_id
                        AND    s.actor_role = 'STAFF'
                        AND    s.action = 'APPROVE'
                        AND    s.created_at <= v.created_at)
UNION ALL
-- 11. Akad dijadwalkan harus punya tepat satu jadwal ACTIVE; akad selesai harus
--     punya jadwal DONE. Keduanya harus punya SPK.
SELECT 'jadwal akad atau SPK tidak sesuai status', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('AKAD_SCHEDULED', 'COMPLETED')
AND    (NOT EXISTS (SELECT 1 FROM gry_akad_schedules k
                    WHERE  k.applications_id = a.applications_id
                    AND    k.status = DECODE(a.status, 'AKAD_SCHEDULED', 'ACTIVE', 'DONE'))
        OR NOT EXISTS (SELECT 1 FROM gry_credit_letters c WHERE c.applications_id = a.applications_id))
UNION ALL
-- 12. Jadwal ACTIVE hanya boleh ada saat pengajuan AKAD_SCHEDULED
SELECT 'jadwal akad aktif di luar status akad', a.application_number
FROM   gry_applications a
JOIN   gry_akad_schedules k ON k.applications_id = a.applications_id
WHERE  k.status = 'ACTIVE'
AND    a.status <> 'AKAD_SCHEDULED';


-- Periksa hasilnya
SELECT COUNT(*) AS baris_bermasalah FROM gry_cek_validasi;
