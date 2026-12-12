-- 05 View laporan untuk dashboard dan backend (Lab sesi 23)
-- Nama view WAJIB persis: gry_lap_ringkasan, gry_lap_tanpa_pasangan, gry_cek_validasi, gry_query_utama.


-- =============================================================================
-- 1. Laporan ringkasan untuk dashboard (MVP 10)
--    Per kota: jumlah pengajuan per status, tingkat persetujuan, rata-rata lama
--    proses (hari) dari dikirim sampai diputuskan, dan total pinjaman disetujui.
--    Data UJI tidak dihitung.
-- =============================================================================
CREATE OR REPLACE VIEW gry_lap_ringkasan AS
SELECT p.city                                                           AS kota,
       COUNT(*)                                                         AS jumlah_pengajuan,
       COUNT(CASE WHEN a.status = 'SUBMITTED' THEN 1 END)               AS submitted,
       COUNT(CASE WHEN a.status = 'DOCUMENT_VERIFICATION' THEN 1 END)   AS verifikasi_dokumen,
       COUNT(CASE WHEN a.status = 'DOCUMENT_REVISION' THEN 1 END)       AS perlu_perbaikan,
       COUNT(CASE WHEN a.status = 'CREDIT_SCORING' THEN 1 END)          AS credit_scoring,
       COUNT(CASE WHEN a.status = 'UNDER_REVIEW' THEN 1 END)            AS under_review,
       COUNT(CASE WHEN a.status = 'APPROVED' THEN 1 END)                AS approved,
       COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END)                AS rejected,
       -- persen disetujui dari pengajuan yang SUDAH diputuskan; NULL bila belum ada
       ROUND(100 * COUNT(CASE WHEN a.status = 'APPROVED' THEN 1 END)
             / NULLIF(COUNT(CASE WHEN a.status IN ('APPROVED', 'REJECTED') THEN 1 END), 0), 1)
                                                                        AS persen_disetujui,
       ROUND(AVG(CAST(a.decided_at AS DATE) - CAST(a.submitted_at AS DATE)), 1)
                                                                        AS rata_hari_proses,
       SUM(CASE WHEN a.status = 'APPROVED' THEN a.loan_amount ELSE 0 END)
                                                                        AS pinjaman_disetujui
FROM   gry_applications a
JOIN   gry_properties p ON p.properties_id = a.properties_id
WHERE  a.application_number NOT LIKE 'UJI-%'
GROUP  BY p.city;


-- =============================================================================
-- 2. Data tanpa pasangan (di luar data UJI)
-- =============================================================================
CREATE OR REPLACE VIEW gry_lap_tanpa_pasangan AS
SELECT 'developer tanpa properti' AS kasus, d.name AS data
FROM   gry_developers d
LEFT   JOIN gry_properties p ON p.developers_id = d.developers_id
WHERE  p.properties_id IS NULL
AND    d.name NOT LIKE 'UJI%'
UNION ALL
SELECT 'properti tanpa pengajuan', p.name
FROM   gry_properties p
LEFT   JOIN gry_applications a ON a.properties_id = p.properties_id
WHERE  a.applications_id IS NULL
AND    p.name NOT LIKE 'UJI%'
UNION ALL
SELECT 'produk bunga tanpa pengajuan', r.rate_name
FROM   gry_rates r
LEFT   JOIN gry_applications a ON a.rates_id = r.rates_id
WHERE  a.applications_id IS NULL
AND    r.rate_name NOT LIKE 'UJI%'
UNION ALL
-- Nama dan email nasabah terenkripsi (enc:v1), jadi yang ditampilkan id-nya
-- dan akun UJI dikenali dari password_hash simulasi buatan 04-test-data.sql.
SELECT 'nasabah tanpa pengajuan', 'app_users_id ' || u.app_users_id
FROM   gry_app_users u
LEFT   JOIN gry_applications a ON a.app_users_id = u.app_users_id
WHERE  a.applications_id IS NULL
AND    u.role = 'NASABAH'
AND    u.password_hash <> 'HASH-SIMULASI-BUKAN-PASSWORD';


-- =============================================================================
-- 3. Validasi aturan bisnis yang TIDAK bisa dijaga CHECK, karena melibatkan
--    lebih dari satu baris atau tabel. Data sehat = 0 baris.
--
--    Aturan 1-3 diperiksa pada semua pengajuan (termasuk UJI).
--    Aturan 4-9 membutuhkan data child (dokumen, skor, keputusan, riwayat) atau
--    data peran. Aturan 4-7 mengecualikan data UJI karena data UJI hanya berisi
--    baris pengajuan untuk keperluan uji performa.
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
-- 4. Lolos verifikasi hanya bila keempat dokumen wajib (KTP, NPWP, slip gaji,
--    rekening koran) versi terbaru sudah VERIFIED. Keempat jenis disebut
--    eksplisit di IN, dan angka 4 adalah jumlah anggota daftar tersebut, supaya
--    jenis kelima yang ditambahkan kelak tidak diam-diam ikut terhitung.
SELECT 'dokumen wajib belum lengkap terverifikasi', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('CREDIT_SCORING', 'UNDER_REVIEW', 'APPROVED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    (SELECT COUNT(DISTINCT d.doc_type)
        FROM   gry_documents d
        WHERE  d.applications_id = a.applications_id
        AND    d.doc_type IN ('KTP', 'NPWP', 'SLIP_GAJI', 'REKENING_KORAN')
        AND    d.is_latest = 1
        AND    d.verification_status = 'VERIFIED') < 4
UNION ALL
-- 5. Sesudah tahap scoring, skor harus ada
SELECT 'belum punya skor kredit', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('UNDER_REVIEW', 'APPROVED', 'REJECTED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    NOT EXISTS (SELECT 1 FROM gry_scores s WHERE s.applications_id = a.applications_id)
UNION ALL
-- 6. Status APPROVED / REJECTED harus didukung catatan keputusan yang sesuai
SELECT 'keputusan staf tidak tercatat', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('APPROVED', 'REJECTED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    NOT EXISTS (SELECT 1 FROM gry_approvals v
                   WHERE  v.applications_id = a.applications_id
                   AND    v.action = DECODE(a.status, 'APPROVED', 'APPROVE', 'REJECT'))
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
-- 9. Verifikator dokumen dan pemutus pengajuan harus ber-role STAFF
-- (email terenkripsi, jadi yang ditampilkan id user)
SELECT 'verifikator atau pemutus bukan staf', 'app_users_id ' || u.app_users_id
FROM   gry_app_users u
WHERE  u.role <> 'STAFF'
AND    (EXISTS (SELECT 1 FROM gry_documents d WHERE d.verified_by = u.app_users_id)
        OR EXISTS (SELECT 1 FROM gry_approvals v WHERE v.reviewer_id = u.app_users_id));


-- =============================================================================
-- 4. Query yang paling sering dipakai aplikasi (MVP 9 Pelacakan status):
--    nasabah melihat pengajuan miliknya pada rentang waktu tertentu.
--
--    PERHATIAN: nilai contoh di WHERE (uji0001, Maret 2026) berasal dari
--    04-test-data.sql, bukan dari 02-seed.sql. Jika 04 belum dijalankan, view
--    ini valid tetapi mengembalikan 0 baris -- itu bukan tanda ada yang salah.
--    Definisi view sengaja memakai nilai contoh agar rencana eksekusinya bisa
--    diperiksa di 07-index.sql: tabel berisi 50.000 baris UJI, uji0001 memiliki
--    100 pengajuan, dan 9 di antaranya masuk rentang Maret 2026. Selektivitas
--    9 dari 50.000 itulah yang membuat perbedaan plan sebelum/sesudah index
--    terlihat jelas.
--    Nilai contoh: akun test uji0001, bulan Maret 2026.
--    Email terenkripsi (enc:v1, IV acak) sehingga tidak bisa dicari dengan "=";
--    id uji0001 diambil dari pengajuan UJI-000500 miliknya (04-test-data.sql:
--    pengajuan ke-n milik uji(MOD(n,500)+1)), lewat index unik application_number.
--    Pada backend, subquery ini diganti id nasabah yang sedang login:
--        WHERE a.app_users_id = :user_id AND a.submitted_at >= :dari AND ...
-- =============================================================================
CREATE OR REPLACE VIEW gry_query_utama AS
SELECT a.applications_id,
       a.application_number,
       a.status,
       a.loan_amount,
       a.monthly_installment,
       a.submitted_at,
       a.decided_at
FROM   gry_applications a
WHERE  a.app_users_id = (SELECT x.app_users_id FROM gry_applications x
                         WHERE  x.application_number = 'UJI-000500')
AND    a.submitted_at >= TIMESTAMP '2026-03-01 00:00:00'
AND    a.submitted_at <  TIMESTAMP '2026-04-01 00:00:00';


-- =============================================================================
-- Tampilkan hasilnya
-- gry_query_utama di bawah hanya berisi baris bila 04-test-data.sql sudah jalan.
-- =============================================================================
SELECT * FROM gry_lap_ringkasan ORDER BY kota;
SELECT * FROM gry_lap_tanpa_pasangan ORDER BY kasus, data;
SELECT COUNT(*) AS baris_bermasalah FROM gry_cek_validasi;
SELECT * FROM gry_query_utama ORDER BY submitted_at;
