-- 02 Data contoh (Lab sesi 22)
-- Minimal 3 baris per tabel, data simulasi saja: kode bertanda SIM, email example.com,
-- password_hash berisi teks placeholder (mis. 'HASH-SIMULASI-BUKAN-PASSWORD').
-- Siapkan juga satu data parent yang sengaja belum punya pasangan (dipakai laporan sesi 23).
--
-- Group  : GRY_ (Griya Digital) · dijalankan setelah 01-ddl.sql
-- Isi     : 11 tabel, seluruhnya di atas batas minimum 3 baris.
--
-- Data parent yang SENGAJA tanpa pasangan (bahan laporan sesi 23):
--   1. GRY_DEVELOPERS  'SIM PT Cakrawala Properti'   -> belum punya properti
--   2. GRY_PROPERTIES  'SIM Bukit Cemara Tipe 60'    -> belum punya foto & pengajuan
--   3. GRY_RATES       'SIM KPR Subsidi'             -> belum dipakai pengajuan
--   4. GRY_APP_USERS   'galih@example.com'           -> nasabah tanpa simulasi & pengajuan
--
-- Pencarian id parent memakai subquery pada kolom natural key tiap tabel:
--   GRY_APP_USERS.email · GRY_DEVELOPERS.name · GRY_RATES.rate_name
--   GRY_PROPERTIES.name · GRY_APPLICATIONS.application_number


-- =============================================================================
-- 0. Kosongkan isi tabel (child -> parent) supaya aman dijalankan ulang
-- =============================================================================

-- Tabel dari 12-handoff.sql. Parameter simulasi tidak dihapus (satu baris
-- konfigurasi), hanya dilepas dari produk bunga dan pengguna yang akan dihapus.
DELETE FROM gry_inbox_notifications;
DELETE FROM gry_app_confirmations;
DELETE FROM gry_revision_requests;
DELETE FROM gry_audit_logs;
UPDATE gry_simulation_parameters SET preview_rates_id = NULL, updated_by = NULL;
DELETE FROM gry_approvals;
DELETE FROM gry_status_history;
DELETE FROM gry_scores;
DELETE FROM gry_documents;
DELETE FROM gry_applications;
DELETE FROM gry_simulations;
DELETE FROM gry_property_images;
DELETE FROM gry_properties;
DELETE FROM gry_rates;
DELETE FROM gry_developers;
DELETE FROM gry_app_users;
COMMIT;


-- =============================================================================
-- 1. GRY_APP_USERS (parent) - 10 baris
-- password_hash sengaja placeholder, bukan hash asli.
-- =============================================================================

INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Admin Utama',     'admin@example.com',  'HASH-SIMULASI-BUKAN-PASSWORD', 'ADMIN',   '02150000001');
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Hendra Wijaya',   'staff1@example.com', 'HASH-SIMULASI-BUKAN-PASSWORD', 'STAFF',   '02150000002');
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Maya Kusuma',     'staff2@example.com', 'HASH-SIMULASI-BUKAN-PASSWORD', 'STAFF',   '02150000003');
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Andi Pratama',    'andi@example.com',   'HASH-SIMULASI-BUKAN-PASSWORD', 'NASABAH', '081200000001');
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Siti Rahmawati',  'siti@example.com',   'HASH-SIMULASI-BUKAN-PASSWORD', 'NASABAH', '081200000002');
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Budi Hartono',    'budi@example.com',   'HASH-SIMULASI-BUKAN-PASSWORD', 'NASABAH', '081200000003');
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Dewi Lestari',    'dewi@example.com',   'HASH-SIMULASI-BUKAN-PASSWORD', 'NASABAH', '081200000004');
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Rizky Ramadhan',  'rizky@example.com',  'HASH-SIMULASI-BUKAN-PASSWORD', 'NASABAH', '081200000005');
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Fitri Handayani', 'fitri@example.com',  'HASH-SIMULASI-BUKAN-PASSWORD', 'NASABAH', '081200000006');

-- TANPA PASANGAN: nasabah yang belum pernah simulasi maupun mengajukan
INSERT INTO gry_app_users (name, email, password_hash, role, phone) VALUES
    ('SIM Galih Nugroho',   'galih@example.com',  'HASH-SIMULASI-BUKAN-PASSWORD', 'NASABAH', '081200000007');


-- =============================================================================
-- 2. GRY_DEVELOPERS (parent) - 4 baris
-- =============================================================================

INSERT INTO gry_developers (name, contact_person, phone) VALUES
    ('SIM PT Griya Sejahtera',    'SIM Bambang Supriyadi', '02155510001');
INSERT INTO gry_developers (name, contact_person, phone) VALUES
    ('SIM PT Bumi Permata Indah', 'SIM Lina Marlina',      '02155510002');
INSERT INTO gry_developers (name, contact_person, phone, is_active) VALUES
    ('SIM PT Anggrek Land',       'SIM Agus Setiawan',     '02155510003', 0);

-- TANPA PASANGAN: developer yang belum menyetorkan satu pun listing properti
INSERT INTO gry_developers (name, contact_person, phone) VALUES
    ('SIM PT Cakrawala Properti', 'SIM Rina Oktaviani',    '02155510004');


-- =============================================================================
-- 3. GRY_RATES (parent) - 6 baris
-- =============================================================================

INSERT INTO gry_rates (rate_name, interest_rate, min_tenor_months, max_tenor_months) VALUES
    ('SIM KPR Fixed 1 Tahun', 5.75,  12, 120);
INSERT INTO gry_rates (rate_name, interest_rate, min_tenor_months, max_tenor_months) VALUES
    ('SIM KPR Fixed 3 Tahun', 6.75,  12, 240);
INSERT INTO gry_rates (rate_name, interest_rate, min_tenor_months, max_tenor_months) VALUES
    ('SIM KPR Fixed 5 Tahun', 7.25,  60, 240);
INSERT INTO gry_rates (rate_name, interest_rate, min_tenor_months, max_tenor_months) VALUES
    ('SIM KPR Reguler',       9.50,  12, 360);
INSERT INTO gry_rates (rate_name, interest_rate, min_tenor_months, max_tenor_months, is_active) VALUES
    ('SIM Promo Akhir Tahun', 6.25,  12, 180, 0);

-- TANPA PASANGAN: produk bunga yang belum pernah dipakai pengajuan
INSERT INTO gry_rates (rate_name, interest_rate, min_tenor_months, max_tenor_months) VALUES
    ('SIM KPR Subsidi',       5.00,  60, 240);


-- =============================================================================
-- 4. GRY_PROPERTIES (child dari GRY_DEVELOPERS) - 7 baris
-- =============================================================================

INSERT INTO gry_properties (developers_id, name, price, address, city, province, description, status)
VALUES ((SELECT developers_id FROM gry_developers WHERE name = 'SIM PT Griya Sejahtera'),
        'SIM Cluster Harmoni Tipe 36', 450000000, 'Jl. Melati Raya No. 10',
        'Bekasi', 'Jawa Barat', 'SIM rumah 2 kamar tidur, carport, dekat akses tol.', 'AVAILABLE');

INSERT INTO gry_properties (developers_id, name, price, address, city, province, description, status)
VALUES ((SELECT developers_id FROM gry_developers WHERE name = 'SIM PT Griya Sejahtera'),
        'SIM Cluster Harmoni Tipe 45', 625000000, 'Jl. Melati Raya No. 25',
        'Bekasi', 'Jawa Barat', 'SIM rumah 3 kamar tidur, taman belakang.', 'AVAILABLE');

INSERT INTO gry_properties (developers_id, name, price, address, city, province, description, status)
VALUES ((SELECT developers_id FROM gry_developers WHERE name = 'SIM PT Bumi Permata Indah'),
        'SIM Green Valley Tipe 54', 780000000, 'Jl. Raya Sawangan Km. 4',
        'Depok', 'Jawa Barat', 'SIM rumah 3 kamar tidur, ruang kerja, dekat stasiun.', 'AVAILABLE');

INSERT INTO gry_properties (developers_id, name, price, address, city, province, description, status)
VALUES ((SELECT developers_id FROM gry_developers WHERE name = 'SIM PT Bumi Permata Indah'),
        'SIM Grand Permata Tipe 70', 1250000000, 'Jl. Pahlawan Seribu Blok C',
        'Tangerang Selatan', 'Banten', 'SIM rumah 2 lantai, 4 kamar tidur.', 'AVAILABLE');

INSERT INTO gry_properties (developers_id, name, price, address, city, province, description, status)
VALUES ((SELECT developers_id FROM gry_developers WHERE name = 'SIM PT Griya Sejahtera'),
        'SIM Puri Asri Tipe 36', 385000000, 'Jl. Kenanga No. 7',
        'Bogor', 'Jawa Barat', 'SIM rumah 2 kamar tidur, sudah terjual.', 'SOLD');

INSERT INTO gry_properties (developers_id, name, price, address, city, province, description, status)
VALUES ((SELECT developers_id FROM gry_developers WHERE name = 'SIM PT Anggrek Land'),
        'SIM Taman Anggrek Tipe 45', 560000000, 'Jl. Anggrek Indah No. 3',
        'Bekasi', 'Jawa Barat', 'SIM listing ditarik sementara oleh developer.', 'INACTIVE');

-- TANPA PASANGAN: properti yang belum punya foto maupun pengajuan
INSERT INTO gry_properties (developers_id, name, price, address, city, province, description, status)
VALUES ((SELECT developers_id FROM gry_developers WHERE name = 'SIM PT Bumi Permata Indah'),
        'SIM Bukit Cemara Tipe 60', 890000000, 'Jl. Cemara Asri No. 12',
        'Depok', 'Jawa Barat', 'SIM listing baru, foto dan brosur belum diunggah.', 'AVAILABLE');


-- =============================================================================
-- 5. GRY_PROPERTY_IMAGES (child dari GRY_PROPERTIES) - 8 baris
-- =============================================================================

INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
VALUES ((SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 36'),
        '/uploads/properties/sim-harmoni-36-depan.jpg', 1, 1);
INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
VALUES ((SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 36'),
        '/uploads/properties/sim-harmoni-36-ruang-tamu.jpg', 0, 2);
INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
VALUES ((SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 45'),
        '/uploads/properties/sim-harmoni-45-depan.jpg', 1, 1);
INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
VALUES ((SELECT properties_id FROM gry_properties WHERE name = 'SIM Green Valley Tipe 54'),
        '/uploads/properties/sim-green-valley-54-depan.jpg', 1, 1);
INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
VALUES ((SELECT properties_id FROM gry_properties WHERE name = 'SIM Green Valley Tipe 54'),
        '/uploads/properties/sim-green-valley-54-taman.jpg', 0, 2);
INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
VALUES ((SELECT properties_id FROM gry_properties WHERE name = 'SIM Grand Permata Tipe 70'),
        '/uploads/properties/sim-grand-permata-70-depan.jpg', 1, 1);
INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
VALUES ((SELECT properties_id FROM gry_properties WHERE name = 'SIM Puri Asri Tipe 36'),
        '/uploads/properties/sim-puri-asri-36-depan.jpg', 1, 1);
INSERT INTO gry_property_images (properties_id, url, is_primary, sort_order)
VALUES ((SELECT properties_id FROM gry_properties WHERE name = 'SIM Taman Anggrek Tipe 45'),
        '/uploads/properties/sim-taman-anggrek-45-depan.jpg', 1, 1);


-- =============================================================================
-- 6. GRY_SIMULATIONS (child dari GRY_APP_USERS, GRY_PROPERTIES, GRY_RATES) - 10 baris
-- simulation_type INSTALLMENT  = Simulasi KPR (rumus anuitas)
-- simulation_type AFFORDABILITY = Cek Kemampuan: cicilan maksimal 40% penghasilan
--   dikurangi cicilan berjalan, asumsi DP 20%, dibulatkan ke bawah per Rp1 juta
-- =============================================================================

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        property_price, dp_percentage, interest_rate_snapshot, tenor_months, monthly_installment, created_at)
VALUES ((SELECT app_users_id FROM gry_app_users WHERE email = 'andi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 36'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        'INSTALLMENT', 450000000, 20, 7.25, 180, 3286306, SYSTIMESTAMP - INTERVAL '26' DAY);

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        property_price, dp_percentage, interest_rate_snapshot, tenor_months, monthly_installment, created_at)
VALUES ((SELECT app_users_id FROM gry_app_users WHERE email = 'siti@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 45'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Reguler'),
        'INSTALLMENT', 625000000, 15, 9.50, 240, 4951947, SYSTIMESTAMP - INTERVAL '8' DAY);

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        property_price, dp_percentage, interest_rate_snapshot, tenor_months, monthly_installment, created_at)
VALUES ((SELECT app_users_id FROM gry_app_users WHERE email = 'budi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 45'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Reguler'),
        'INSTALLMENT', 625000000, 10, 9.50, 180, 5873764, SYSTIMESTAMP - INTERVAL '19' DAY);

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        property_price, dp_percentage, interest_rate_snapshot, tenor_months, monthly_installment, created_at)
VALUES ((SELECT app_users_id FROM gry_app_users WHERE email = 'dewi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Green Valley Tipe 54'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        'INSTALLMENT', 780000000, 25, 7.25, 240, 4623700, SYSTIMESTAMP - INTERVAL '2' DAY);

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        property_price, dp_percentage, interest_rate_snapshot, tenor_months, monthly_installment, created_at)
VALUES ((SELECT app_users_id FROM gry_app_users WHERE email = 'rizky@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Grand Permata Tipe 70'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Reguler'),
        'INSTALLMENT', 1250000000, 30, 9.50, 240, 8156148, SYSTIMESTAMP - INTERVAL '4' DAY);

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        property_price, dp_percentage, interest_rate_snapshot, tenor_months, monthly_installment, created_at)
VALUES ((SELECT app_users_id FROM gry_app_users WHERE email = 'fitri@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Green Valley Tipe 54'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        'INSTALLMENT', 780000000, 20, 7.25, 180, 5696264, SYSTIMESTAMP - INTERVAL '3' DAY);

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        monthly_income, existing_installment, dp_percentage, interest_rate_snapshot, tenor_months,
        max_affordable_price, created_at)
VALUES ((SELECT app_users_id FROM gry_app_users WHERE email = 'andi@example.com'), NULL,
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        'AFFORDABILITY', 12000000, 1000000, 20, 7.25, 180, 520000000, SYSTIMESTAMP - INTERVAL '27' DAY);

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        monthly_income, existing_installment, dp_percentage, interest_rate_snapshot, tenor_months,
        max_affordable_price, created_at)
VALUES ((SELECT app_users_id FROM gry_app_users WHERE email = 'budi@example.com'), NULL,
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Reguler'),
        'AFFORDABILITY', 9000000, 2500000, 20, 9.50, 180, 131000000, SYSTIMESTAMP - INTERVAL '20' DAY);

-- Pengunjung yang belum login: app_users_id bernilai NULL
INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        property_price, dp_percentage, interest_rate_snapshot, tenor_months, monthly_installment, created_at)
VALUES (NULL,
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 36'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        'INSTALLMENT', 450000000, 10, 7.25, 120, 4754742, SYSTIMESTAMP - INTERVAL '5' DAY);

INSERT INTO gry_simulations (app_users_id, properties_id, rates_id, simulation_type,
        monthly_income, existing_installment, dp_percentage, interest_rate_snapshot, tenor_months,
        max_affordable_price, created_at)
VALUES (NULL, NULL,
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        'AFFORDABILITY', 7500000, 0, 20, 7.25, 240, 474000000, SYSTIMESTAMP - INTERVAL '1' DAY);


-- =============================================================================
-- 7. GRY_APPLICATIONS (child dari GRY_APP_USERS, GRY_PROPERTIES, GRY_RATES) - 6 baris
-- Keenam status terpakai. monthly_installment dihitung dengan rumus anuitas
--   M = P * i / (1 - (1+i)^-n), i = bunga tahunan / 12 / 100
-- =============================================================================

-- APPROVED - rasio cicilan sehat 35.7%
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, submitted_at, decided_at)
VALUES ('SIM-KPR-00001',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'andi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 36'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        360000000, 180, 20, 450000000, 7.25, 3286306,
        12000000, 1000000, DATE '1992-03-14', 'KARYAWAN_TETAP', 72,
        'APPROVED', SYSTIMESTAMP - INTERVAL '25' DAY, SYSTIMESTAMP - INTERVAL '20' DAY);

-- UNDER_REVIEW - rasio 38.6%, masih ditelaah staf
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, submitted_at)
VALUES ('SIM-KPR-00002',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'siti@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 45'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Reguler'),
        531250000, 240, 15, 625000000, 9.50, 4951947,
        18000000, 2000000, DATE '1997-08-02', 'KARYAWAN_TETAP', 36,
        'UNDER_REVIEW', SYSTIMESTAMP - INTERVAL '6' DAY);

-- REJECTED - rasio cicilan 93%, jauh di atas batas wajar
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, submitted_at, decided_at)
VALUES ('SIM-KPR-00003',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'budi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Cluster Harmoni Tipe 45'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Reguler'),
        562500000, 180, 10, 625000000, 9.50, 5873764,
        9000000, 2500000, DATE '1985-11-30', 'WIRASWASTA', 24,
        'REJECTED', SYSTIMESTAMP - INTERVAL '18' DAY, SYSTIMESTAMP - INTERVAL '14' DAY);

-- SUBMITTED - dokumen belum diperiksa
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, submitted_at)
VALUES ('SIM-KPR-00004',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'dewi@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Green Valley Tipe 54'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        585000000, 240, 25, 780000000, 7.25, 4623700,
        22000000, 0, DATE '1994-01-21', 'PROFESIONAL', 60,
        'SUBMITTED', SYSTIMESTAMP - INTERVAL '1' DAY);

-- DOCUMENT_VERIFICATION - satu dokumen ditolak, menunggu unggah ulang
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, submitted_at)
VALUES ('SIM-KPR-00005',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'rizky@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Grand Permata Tipe 70'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Reguler'),
        875000000, 240, 30, 1250000000, 9.50, 8156148,
        35000000, 3000000, DATE '1989-06-09', 'KARYAWAN_TETAP', 120,
        'DOCUMENT_VERIFICATION', SYSTIMESTAMP - INTERVAL '3' DAY);

-- CREDIT_SCORING - dokumen lolos, skor sedang dihitung
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, submitted_at)
VALUES ('SIM-KPR-00006',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'fitri@example.com'),
        (SELECT properties_id FROM gry_properties WHERE name = 'SIM Green Valley Tipe 54'),
        (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun'),
        624000000, 180, 20, 780000000, 7.25, 5696264,
        25000000, 1500000, DATE '1991-09-17', 'KARYAWAN_TETAP', 48,
        'CREDIT_SCORING', SYSTIMESTAMP - INTERVAL '2' DAY);


-- =============================================================================
-- 8. GRY_DOCUMENTS (child dari GRY_APPLICATIONS dan GRY_APP_USERS) - 17 baris
-- =============================================================================

INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        'KTP', '/uploads/docs/sim-00001-ktp.jpg', 820000, 'image/jpeg', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '24' DAY, SYSTIMESTAMP - INTERVAL '25' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        'NPWP', '/uploads/docs/sim-00001-npwp.pdf', 310000, 'application/pdf', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '24' DAY, SYSTIMESTAMP - INTERVAL '25' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        'SLIP_GAJI', '/uploads/docs/sim-00001-slip.pdf', 455000, 'application/pdf', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '24' DAY, SYSTIMESTAMP - INTERVAL '25' DAY);

INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00002'),
        'KTP', '/uploads/docs/sim-00002-ktp.jpg', 760000, 'image/jpeg', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
        SYSTIMESTAMP - INTERVAL '5' DAY, SYSTIMESTAMP - INTERVAL '6' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00002'),
        'NPWP', '/uploads/docs/sim-00002-npwp.pdf', 288000, 'application/pdf', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
        SYSTIMESTAMP - INTERVAL '5' DAY, SYSTIMESTAMP - INTERVAL '6' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00002'),
        'SLIP_GAJI', '/uploads/docs/sim-00002-slip.pdf', 512000, 'application/pdf', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
        SYSTIMESTAMP - INTERVAL '5' DAY, SYSTIMESTAMP - INTERVAL '6' DAY);

INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        'KTP', '/uploads/docs/sim-00003-ktp.jpg', 690000, 'image/jpeg', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '17' DAY, SYSTIMESTAMP - INTERVAL '18' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        'SLIP_GAJI', '/uploads/docs/sim-00003-slip.pdf', 401000, 'application/pdf', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '17' DAY, SYSTIMESTAMP - INTERVAL '18' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        'NPWP', '/uploads/docs/sim-00003-npwp.pdf', 265000, 'application/pdf', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '17' DAY, SYSTIMESTAMP - INTERVAL '18' DAY);

-- Belum diperiksa staf: verification_status tetap PENDING
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00004'),
        'KTP', '/uploads/docs/sim-00004-ktp.jpg', 735000, 'image/jpeg',
        SYSTIMESTAMP - INTERVAL '1' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00004'),
        'NPWP', '/uploads/docs/sim-00004-npwp.pdf', 295000, 'application/pdf',
        SYSTIMESTAMP - INTERVAL '1' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00004'),
        'SLIP_GAJI', '/uploads/docs/sim-00004-slip.pdf', 480000, 'application/pdf',
        SYSTIMESTAMP - INTERVAL '1' DAY);

INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00005'),
        'KTP', '/uploads/docs/sim-00005-ktp.jpg', 810000, 'image/jpeg', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
        SYSTIMESTAMP - INTERVAL '2' DAY, SYSTIMESTAMP - INTERVAL '3' DAY);

-- Dokumen DITOLAK, lengkap dengan alasannya
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, rejection_reason, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00005'),
        'SLIP_GAJI', '/uploads/docs/sim-00005-slip.jpg', 1240000, 'image/jpeg', 'REJECTED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
        SYSTIMESTAMP - INTERVAL '2' DAY,
        'SIM slip gaji buram dan nominal tidak terbaca, mohon unggah ulang berkas PDF asli.',
        SYSTIMESTAMP - INTERVAL '3' DAY);

INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00006'),
        'KTP', '/uploads/docs/sim-00006-ktp.jpg', 700000, 'image/jpeg', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '1' DAY, SYSTIMESTAMP - INTERVAL '2' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00006'),
        'NPWP', '/uploads/docs/sim-00006-npwp.pdf', 276000, 'application/pdf', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '1' DAY, SYSTIMESTAMP - INTERVAL '2' DAY);
INSERT INTO gry_documents (applications_id, doc_type, file_url, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00006'),
        'SLIP_GAJI', '/uploads/docs/sim-00006-slip.pdf', 468000, 'application/pdf', 'VERIFIED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        SYSTIMESTAMP - INTERVAL '1' DAY, SYSTIMESTAMP - INTERVAL '2' DAY);


-- =============================================================================
-- 9. GRY_SCORES (child dari GRY_APPLICATIONS) - 3 baris
-- Bobot: rasio cicilan 35 · status pekerjaan 20 · DP 20 · lama bekerja 15 · usia 10
-- Batas tier: LOW >= 80, MEDIUM 60-79, HIGH < 60
-- =============================================================================

INSERT INTO gry_scores (applications_id, score, risk_tier, rule_version, breakdown_json, calculated_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        88.00, 'LOW', 'v1.0',
        '{"dsr":{"nilai":"35.7%","bobot":35,"poin":30},' ||
        '"status_pekerjaan":{"nilai":"KARYAWAN_TETAP","bobot":20,"poin":20},' ||
        '"dp":{"nilai":"20%","bobot":20,"poin":16},' ||
        '"lama_bekerja":{"nilai":"72 bulan","bobot":15,"poin":13},' ||
        '"usia":{"nilai":"34 tahun","bobot":10,"poin":9},"total":88}',
        SYSTIMESTAMP - INTERVAL '22' DAY);

INSERT INTO gry_scores (applications_id, score, risk_tier, rule_version, breakdown_json, calculated_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00002'),
        76.00, 'MEDIUM', 'v1.0',
        '{"dsr":{"nilai":"38.6%","bobot":35,"poin":27},' ||
        '"status_pekerjaan":{"nilai":"KARYAWAN_TETAP","bobot":20,"poin":20},' ||
        '"dp":{"nilai":"15%","bobot":20,"poin":12},' ||
        '"lama_bekerja":{"nilai":"36 bulan","bobot":15,"poin":9},' ||
        '"usia":{"nilai":"29 tahun","bobot":10,"poin":8},"total":76}',
        SYSTIMESTAMP - INTERVAL '5' DAY);

INSERT INTO gry_scores (applications_id, score, risk_tier, rule_version, breakdown_json, calculated_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        37.00, 'HIGH', 'v1.0',
        '{"dsr":{"nilai":"93.0%","bobot":35,"poin":3},' ||
        '"status_pekerjaan":{"nilai":"WIRASWASTA","bobot":20,"poin":10},' ||
        '"dp":{"nilai":"10%","bobot":20,"poin":8},' ||
        '"lama_bekerja":{"nilai":"24 bulan","bobot":15,"poin":6},' ||
        '"usia":{"nilai":"41 tahun","bobot":10,"poin":10},"total":37}',
        SYSTIMESTAMP - INTERVAL '16' DAY);


-- =============================================================================
-- 10. GRY_STATUS_HISTORY (child dari GRY_APPLICATIONS dan GRY_APP_USERS) - 20 baris
-- changed_by NULL = perpindahan status dilakukan otomatis oleh sistem
-- =============================================================================

INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        NULL, 'SUBMITTED', (SELECT app_users_id FROM gry_app_users WHERE email = 'andi@example.com'),
        'SIM pengajuan dikirim nasabah', SYSTIMESTAMP - INTERVAL '25' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        'SUBMITTED', 'DOCUMENT_VERIFICATION',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        'SIM dokumen mulai diperiksa', SYSTIMESTAMP - INTERVAL '24' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        'DOCUMENT_VERIFICATION', 'CREDIT_SCORING', NULL,
        'SIM dokumen lolos, scoring dijalankan otomatis', SYSTIMESTAMP - INTERVAL '22' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        'CREDIT_SCORING', 'UNDER_REVIEW', NULL,
        'SIM skor 88 (LOW), diteruskan ke staf', SYSTIMESTAMP - INTERVAL '22' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        'UNDER_REVIEW', 'APPROVED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        'SIM disetujui', SYSTIMESTAMP - INTERVAL '20' DAY);

INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00002'),
        NULL, 'SUBMITTED', (SELECT app_users_id FROM gry_app_users WHERE email = 'siti@example.com'),
        'SIM pengajuan dikirim nasabah', SYSTIMESTAMP - INTERVAL '6' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00002'),
        'SUBMITTED', 'DOCUMENT_VERIFICATION',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
        'SIM dokumen diperiksa', SYSTIMESTAMP - INTERVAL '5' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00002'),
        'DOCUMENT_VERIFICATION', 'CREDIT_SCORING', NULL,
        'SIM dokumen lolos', SYSTIMESTAMP - INTERVAL '5' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00002'),
        'CREDIT_SCORING', 'UNDER_REVIEW', NULL,
        'SIM skor 76 (MEDIUM), perlu telaah staf', SYSTIMESTAMP - INTERVAL '5' DAY);

INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        NULL, 'SUBMITTED', (SELECT app_users_id FROM gry_app_users WHERE email = 'budi@example.com'),
        'SIM pengajuan dikirim nasabah', SYSTIMESTAMP - INTERVAL '18' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        'SUBMITTED', 'DOCUMENT_VERIFICATION',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        'SIM dokumen diperiksa', SYSTIMESTAMP - INTERVAL '17' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        'DOCUMENT_VERIFICATION', 'CREDIT_SCORING', NULL,
        'SIM dokumen lolos', SYSTIMESTAMP - INTERVAL '16' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        'CREDIT_SCORING', 'UNDER_REVIEW', NULL,
        'SIM skor 37 (HIGH)', SYSTIMESTAMP - INTERVAL '16' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        'UNDER_REVIEW', 'REJECTED',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        'SIM rasio cicilan terhadap penghasilan terlalu tinggi', SYSTIMESTAMP - INTERVAL '14' DAY);

INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00004'),
        NULL, 'SUBMITTED', (SELECT app_users_id FROM gry_app_users WHERE email = 'dewi@example.com'),
        'SIM pengajuan dikirim nasabah', SYSTIMESTAMP - INTERVAL '1' DAY);

INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00005'),
        NULL, 'SUBMITTED', (SELECT app_users_id FROM gry_app_users WHERE email = 'rizky@example.com'),
        'SIM pengajuan dikirim nasabah', SYSTIMESTAMP - INTERVAL '3' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00005'),
        'SUBMITTED', 'DOCUMENT_VERIFICATION',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
        'SIM slip gaji ditolak, menunggu unggah ulang', SYSTIMESTAMP - INTERVAL '2' DAY);

INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00006'),
        NULL, 'SUBMITTED', (SELECT app_users_id FROM gry_app_users WHERE email = 'fitri@example.com'),
        'SIM pengajuan dikirim nasabah', SYSTIMESTAMP - INTERVAL '2' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00006'),
        'SUBMITTED', 'DOCUMENT_VERIFICATION',
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        'SIM dokumen diperiksa', SYSTIMESTAMP - INTERVAL '1' DAY);
INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes, changed_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00006'),
        'DOCUMENT_VERIFICATION', 'CREDIT_SCORING', NULL,
        'SIM dokumen lolos, menunggu hasil scoring', SYSTIMESTAMP - INTERVAL '1' DAY);


-- =============================================================================
-- 11. GRY_APPROVALS (child dari GRY_APPLICATIONS dan GRY_APP_USERS) - 3 baris
-- =============================================================================

INSERT INTO gry_approvals (applications_id, reviewer_id, action, notes, created_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00001'),
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        'APPROVE',
        'SIM skor 88 (LOW). Rasio cicilan 35.7%, karyawan tetap 6 tahun, DP 20%. Disetujui penuh.',
        SYSTIMESTAMP - INTERVAL '20' DAY);

INSERT INTO gry_approvals (applications_id, reviewer_id, action, notes, created_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00003'),
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com'),
        'REJECT',
        'SIM skor 37 (HIGH). Total cicilan mencapai 93% penghasilan bulanan, jauh di atas batas 40%.',
        SYSTIMESTAMP - INTERVAL '14' DAY);

INSERT INTO gry_approvals (applications_id, reviewer_id, action, notes, created_at)
VALUES ((SELECT applications_id FROM gry_applications WHERE application_number = 'SIM-KPR-00005'),
        (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
        'REQUEST_REVISION',
        'SIM slip gaji tidak terbaca, nasabah diminta mengunggah ulang dalam format PDF.',
        SYSTIMESTAMP - INTERVAL '2' DAY);

COMMIT;


-- =============================================================================
-- 12. Verifikasi
-- =============================================================================

-- Jumlah baris per tabel, semuanya harus >= 3
SELECT 'gry_app_users' AS tabel, COUNT(*) AS jumlah FROM gry_app_users
UNION ALL SELECT 'gry_developers',      COUNT(*) FROM gry_developers
UNION ALL SELECT 'gry_rates',           COUNT(*) FROM gry_rates
UNION ALL SELECT 'gry_properties',      COUNT(*) FROM gry_properties
UNION ALL SELECT 'gry_property_images', COUNT(*) FROM gry_property_images
UNION ALL SELECT 'gry_simulations',     COUNT(*) FROM gry_simulations
UNION ALL SELECT 'gry_applications',    COUNT(*) FROM gry_applications
UNION ALL SELECT 'gry_documents',       COUNT(*) FROM gry_documents
UNION ALL SELECT 'gry_scores',          COUNT(*) FROM gry_scores
UNION ALL SELECT 'gry_status_history',  COUNT(*) FROM gry_status_history
UNION ALL SELECT 'gry_approvals',       COUNT(*) FROM gry_approvals;
-- Harapan: 10, 4, 6, 7, 8, 10, 6, 17, 3, 20, 3

-- Data parent tanpa pasangan (bahan laporan sesi 23)
-- Keempat bagian memakai filter UJI yang sama dengan gry_lap_tanpa_pasangan di
-- 05-laporan.sql. Tanpa filter itu, query ini ikut menghitung data uji performa
-- dari 04-test-data.sql, sehingga hasilnya berbeda dari view -- dan perbedaan
-- itu akan terbaca seolah salah satu dari keduanya keliru.
SELECT 'developer tanpa properti' AS kasus, d.name AS data
FROM   gry_developers d
WHERE  NOT EXISTS (SELECT 1 FROM gry_properties p WHERE p.developers_id = d.developers_id)
AND    d.name NOT LIKE 'UJI%'
UNION ALL
SELECT 'properti tanpa pengajuan', p.name
FROM   gry_properties p
WHERE  NOT EXISTS (SELECT 1 FROM gry_applications a WHERE a.properties_id = p.properties_id)
AND    p.name NOT LIKE 'UJI%'
UNION ALL
SELECT 'produk bunga tanpa pengajuan', r.rate_name
FROM   gry_rates r
WHERE  NOT EXISTS (SELECT 1 FROM gry_applications a WHERE a.rates_id = r.rates_id)
AND    r.rate_name NOT LIKE 'UJI%'
UNION ALL
SELECT 'nasabah tanpa pengajuan', u.name
FROM   gry_app_users u
WHERE  u.role = 'NASABAH'
AND    NOT EXISTS (SELECT 1 FROM gry_applications a WHERE a.app_users_id = u.app_users_id)
AND    u.email NOT LIKE 'uji%';