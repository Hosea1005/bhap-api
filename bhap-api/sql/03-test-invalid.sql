-- 03 Test invalid input (Lab sesi 22)
-- Minimal 3 perintah yang HARUS ditolak database. Tulis kode ORA dan nama constraint yang seharusnya muncul.
-- Tidak dipanggil 00-run-all.sql. Jalankan terpisah dengan F5 setelah 00-run-all.sql.
--
-- Group : GRY_ (Griya Digital)
-- Isi   : 13 pengujian, mencakup keempat jenis penolakan yang mungkin terjadi
--         di schema ini: CHECK, UNIQUE, FOREIGN KEY (dua arah), dan NOT NULL.
--
-- Cara membaca hasil: jalankan dengan F5 (Run Script). SQL Developer akan
-- menampilkan satu pesan error per perintah dan melanjutkan ke perintah
-- berikutnya. Seluruh 13 perintah HARUS gagal. Bila ada satu saja yang
-- berhasil, berarti constraint yang bersangkutan tidak terpasang.
--
-- Ringkasan kode ORA yang dipakai:
--   ORA-02290 = CHECK constraint dilanggar
--   ORA-00001 = UNIQUE constraint dilanggar
--   ORA-02291 = FK dilanggar, baris parent tidak ditemukan
--   ORA-02292 = FK dilanggar, baris child masih ada
--   ORA-01400 = kolom NOT NULL diisi NULL


-- =============================================================================
-- 1. Role hanya boleh ADMIN, STAFF, atau NASABAH.
--    Expected: ORA-02290 (ck_gry_app_users_role)
-- =============================================================================
UPDATE gry_app_users
SET    role = 'SUPERADMIN'
WHERE  email = 'andi@example.com';


-- =============================================================================
-- 2. Email pengguna tidak boleh kembar.
--    Expected: ORA-00001 (uq_gry_app_users_email)
-- =============================================================================
INSERT INTO gry_app_users (name, email, password_hash, role, phone)
VALUES ('SIM Andi Kembar', 'andi@example.com', 'HASH-SIMULASI-BUKAN-PASSWORD',
        'NASABAH', '081200000099');


-- =============================================================================
-- 3. Developer yang masih memiliki properti tidak boleh dihapus.
--    SIM PT Griya Sejahtera memiliki 3 properti.
--    Expected: ORA-02292 (fk_gry_properties_developers)
-- =============================================================================
DELETE FROM gry_developers
WHERE  name = 'SIM PT Griya Sejahtera';


-- =============================================================================
-- 4. Properti tidak boleh menunjuk developer yang tidak ada.
--    developers_id 999999 dipastikan tidak pernah dibuat.
--    Expected: ORA-02291 (fk_gry_properties_developers)
-- =============================================================================
INSERT INTO gry_properties (developers_id, name, price, address, city, province, status)
VALUES (999999, 'SIM Properti Developer Hantu', 500000000,
        'Jl. Tidak Ada No. 0', 'Bekasi', 'Jawa Barat', 'AVAILABLE');


-- =============================================================================
-- 5. Status properti hanya boleh AVAILABLE, SOLD, atau INACTIVE.
--    Expected: ORA-02290 (ck_gry_properties_status)
-- =============================================================================
UPDATE gry_properties
SET    status = 'DIJUAL'
WHERE  name = 'SIM Cluster Harmoni Tipe 36';


-- =============================================================================
-- 6. Harga properti harus lebih besar dari nol.
--    Expected: ORA-02290 (ck_gry_properties_price)
-- =============================================================================
UPDATE gry_properties
SET    price = 0
WHERE  name = 'SIM Cluster Harmoni Tipe 45';


-- =============================================================================
-- 7. Tenor pengajuan hanya boleh 12 sampai 360 bulan.
--    Seluruh kolom lain diisi nilai yang sah, sehingga yang gagal benar-benar
--    tenor 480 bulan, bukan kolom lain.
--    Expected: ORA-02290 (ck_gry_applications_tenor)
-- =============================================================================
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status)
VALUES ('SIM-KPR-99901',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'dewi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 36'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        360000000, 480, 20, 450000000, 7.25, 3286306,
        12000000, 1000000, DATE '1992-03-14', 'KARYAWAN_TETAP', 72, 'SUBMITTED');


-- =============================================================================
-- 8. Jenis dokumen hanya boleh KTP, NPWP, atau SLIP_GAJI.
--    Expected: ORA-02290 (ck_gry_documents_type)
-- =============================================================================
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type)
VALUES ((SELECT applications_id FROM gry_applications
         WHERE application_number = 'SIM-KPR-00001'),
        'KARTU_KELUARGA', '/uploads/docs/sim-99901-kk.pdf', 300000, 'application/pdf');


-- =============================================================================
-- 9. Email pengguna wajib diisi.
--    Catatan: NOT NULL ditulis inline pada DDL, sehingga Oracle memberi nama
--    constraint otomatis berbentuk SYS_Cnnnnnn. Pesan errornya menyebut nama
--    kolomnya, bukan nama constraint buatan kita.
--    Expected: ORA-01400 (kolom GRY_APP_USERS.EMAIL)
-- =============================================================================
INSERT INTO gry_app_users (name, email, password_hash, role)
VALUES ('SIM Tanpa Email', NULL, 'HASH-SIMULASI-BUKAN-PASSWORD', 'NASABAH');


-- =============================================================================
-- 10. Dokumen yang ditolak wajib disertai alasan.
--     Expected: ORA-02290 (ck_gry_documents_reason)
-- =============================================================================
UPDATE gry_documents
SET    verification_status = 'REJECTED', rejection_reason = NULL
WHERE  file_url = '/uploads/docs/sim-00001-ktp.jpg';


-- =============================================================================
-- 11. Satu properti hanya boleh punya satu foto utama.
--     Expected: ORA-00001 (gry_uq_property_primary)
-- =============================================================================
UPDATE gry_property_images
SET    is_primary = 1
WHERE  url = '/uploads/properties/sim-harmoni-36-ruang-tamu.jpg';


-- =============================================================================
-- 12. Pengajuan berstatus APPROVED wajib punya tanggal keputusan.
--     Expected: ORA-02290 (ck_gry_applications_decided)
-- =============================================================================
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, decided_at)
VALUES ('SIM-KPR-99902',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'dewi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 36'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        360000000, 180, 20, 450000000, 7.25, 3286306,
        12000000, 1000000, DATE '1992-03-14', 'KARYAWAN_TETAP', 72, 'APPROVED', NULL);


-- =============================================================================
-- 13. Jumlah pinjaman harus lebih besar dari nol.
--     Expected: ORA-02290 (ck_gry_applications_loan)
-- =============================================================================
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, decided_at)
VALUES ('SIM-KPR-99903',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'dewi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 36'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        0, 180, 20, 450000000, 7.25, 3286306,
        12000000, 1000000, DATE '1992-03-14', 'KARYAWAN_TETAP', 72, 'SUBMITTED', NULL);


-- =============================================================================
-- Batalkan apa pun yang sempat tersimpan. Bila seluruh perintah di atas gagal
-- seperti yang diharapkan, perintah ini tidak mengubah apa-apa.
-- =============================================================================
ROLLBACK;


-- =============================================================================
-- Pemeriksaan sesudah menjalankan berkas ini
-- Ketiga query berikut membuktikan tidak ada satu pun data yang berubah.
-- =============================================================================

-- Role Andi harus tetap NASABAH (uji 1 gagal)
SELECT name, role FROM gry_app_users WHERE email = 'andi@example.com';

-- Jumlah pengguna SIM harus tetap 10, di luar data UJI (uji 2 dan 9 gagal)
SELECT COUNT(*) AS jumlah_pengguna FROM gry_app_users
WHERE  email NOT LIKE 'uji%';

-- Developer SIM harus tetap 4 dan propertinya tetap 7 (uji 3 dan 4 gagal)
SELECT (SELECT COUNT(*) FROM gry_developers WHERE name NOT LIKE 'UJI%') AS jumlah_developer,
       (SELECT COUNT(*) FROM gry_properties WHERE name NOT LIKE 'UJI%') AS jumlah_properti
FROM   dual;