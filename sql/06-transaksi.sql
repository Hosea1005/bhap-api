-- 06 Proses bisnis sebagai transaksi (Lab sesi 23)
-- Proses : staf memutus pengajuan KPR (MVP 8). Satu keputusan mengubah beberapa
--          tabel sekaligus, sehingga harus berhasil semua atau batal semua.
-- Tidak dipanggil 00-run-all.sql. Jalankan dengan F5 setelah 00-run-all.sql.
-- Aman dijalankan berulang: setiap perintah di Skenario A punya syarat sendiri,
-- sehingga eksekusi kedua tidak mengubah apa pun (lihat catatan di Skenario A).


-- =============================================================================
-- Skenario A: berhasil -> COMMIT
-- Staf 2 menyetujui SIM-KPR-00002 (UNDER_REVIEW).
-- =============================================================================

-- Sebelum
SELECT a.application_number, a.status, a.decided_at,
       (SELECT COUNT(*) FROM gry_approvals v WHERE v.applications_id = a.applications_id)      AS jml_keputusan,
       (SELECT COUNT(*) FROM gry_status_history h WHERE h.applications_id = a.applications_id) AS jml_riwayat
FROM   gry_applications a
WHERE  a.application_number = 'SIM-KPR-00002';

-- Ketiga perintah di bawah masing-masing diberi syarat, bukan hanya langkah 1.
-- Jika hanya UPDATE yang dijaga, eksekusi kedua akan melewati langkah 1 (0 baris)
-- tetapi tetap menjalankan langkah 2 dan 3, lalu COMMIT. Akibatnya satu pengajuan
-- punya dua baris keputusan dan dua baris linimasa APPROVED -- data rusak tanpa
-- satu pun pesan error.

-- 1) ubah status. Syarat status = 'UNDER_REVIEW' mencegah keputusan ganda.
UPDATE gry_applications
SET    status = 'APPROVED', decided_at = SYSTIMESTAMP, updated_at = SYSTIMESTAMP
WHERE  application_number = 'SIM-KPR-00002'
AND    status = 'UNDER_REVIEW';

-- 2) catat keputusan beserta alasannya. INSERT ... SELECT dipakai agar syaratnya
--    bisa ditulis di WHERE: hanya jalan kalau status sudah APPROVED (langkah 1
--    berhasil) dan belum ada baris keputusan untuk pengajuan ini.
INSERT INTO gry_approvals (applications_id, reviewer_id, action, notes)
SELECT a.applications_id,
       (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
       'APPROVE', 'SIM skor 76 (MEDIUM), rasio cicilan 38.6% masih di bawah batas 40%.'
FROM   gry_applications a
WHERE  a.application_number = 'SIM-KPR-00002'
AND    a.status = 'APPROVED'
AND    NOT EXISTS (SELECT 1 FROM gry_approvals v
                   WHERE  v.applications_id = a.applications_id);

-- 3) tambah linimasa, dengan syarat yang sama
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes)
SELECT a.applications_id, 'UNDER_REVIEW', 'APPROVED',
       (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
       'SIM disetujui'
FROM   gry_applications a
WHERE  a.application_number = 'SIM-KPR-00002'
AND    a.status = 'APPROVED'
AND    NOT EXISTS (SELECT 1 FROM gry_status_history h
                   WHERE  h.applications_id = a.applications_id
                   AND    h.to_status = 'APPROVED');

COMMIT;

-- Sesudah: status APPROVED, jml_keputusan 1, jml_riwayat 5.
-- Angka ini tetap sama berapa kali pun blok Skenario A dijalankan ulang.
SELECT a.application_number, a.status, a.decided_at,
       (SELECT COUNT(*) FROM gry_approvals v WHERE v.applications_id = a.applications_id)      AS jml_keputusan,
       (SELECT COUNT(*) FROM gry_status_history h WHERE h.applications_id = a.applications_id) AS jml_riwayat
FROM   gry_applications a
WHERE  a.application_number = 'SIM-KPR-00002';


-- =============================================================================
-- Skenario B: perintah kedua ditolak constraint -> ROLLBACK
-- Staf mencoba menolak SIM-KPR-00004, tetapi tanggal keputusan lupa diisi.
-- =============================================================================

-- Sebelum: status SUBMITTED, jml_keputusan 0
SELECT a.application_number, a.status, a.decided_at,
       (SELECT COUNT(*) FROM gry_approvals v WHERE v.applications_id = a.applications_id) AS jml_keputusan
FROM   gry_applications a
WHERE  a.application_number = 'SIM-KPR-00004';

-- 1) berhasil
INSERT INTO gry_approvals (applications_id, reviewer_id, action, notes)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00004'),
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        'REJECT', 'SIM percobaan penolakan');

-- 2) DITOLAK: status REJECTED tanpa decided_at
--    expected ORA-02290 (ck_gry_applications_decided)
UPDATE gry_applications
SET    status = 'REJECTED'
WHERE  application_number = 'SIM-KPR-00004';

-- Oracle hanya membatalkan perintah yang gagal; INSERT di langkah 1 masih
-- tertunda. ROLLBACK membatalkan seluruh transaksi.
ROLLBACK;

-- Sesudah ROLLBACK: harus sama dengan "sebelum" (SUBMITTED, jml_keputusan 0)
SELECT a.application_number, a.status, a.decided_at,
       (SELECT COUNT(*) FROM gry_approvals v WHERE v.applications_id = a.applications_id) AS jml_keputusan
FROM   gry_applications a
WHERE  a.application_number = 'SIM-KPR-00004';

-- Harus 0
SELECT COUNT(*) AS baris_bermasalah FROM gry_cek_validasi;
