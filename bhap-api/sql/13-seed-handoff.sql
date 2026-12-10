-- 13 Data SIM untuk kolom dan tabel dari 12-handoff.sql. Dijalankan sesudah
-- 02-seed.sql. Hanya menyentuh baris SIM (dicari lewat natural key), jadi aman
-- dijalankan berkali-kali dan tidak mengubah data lain.
--
-- Isi:
--   1. Atribut katalog properti, kontak developer, masa bunga tetap.
--   2. Dokumen keempat (REKENING_KORAN) untuk setiap pengajuan SIM, karena
--      handoff mewajibkan empat dokumen (aturan 4 di gry_cek_validasi).
--   3. SIM-KPR-00005 (slip gaji ditolak) dipindah ke DOCUMENT_REVISION,
--      lengkap dengan riwayat, permintaan perbaikan, dan tenggat.
--   4. Data form I1 (cabang, sumber DP, dst.) dan plafon disetujui.

-- =============================================================================
-- 1. Data master
-- =============================================================================
UPDATE gry_properties p
SET    (area, bedrooms, bathrooms, land_area, building_area, type) = (
        SELECT s.area, s.bedrooms, s.bathrooms, s.land_area, s.building_area, s.type
        FROM (
            SELECT 'SIM Cluster Harmoni Tipe 36' AS name, 'Bekasi Utara' AS area, 2 AS bedrooms, 1 AS bathrooms, 72 AS land_area, 36 AS building_area, 'RUMAH' AS type FROM dual UNION ALL
            SELECT 'SIM Cluster Harmoni Tipe 45', 'Bekasi Utara', 3, 2, 90, 45, 'RUMAH' FROM dual UNION ALL
            SELECT 'SIM Green Valley Tipe 54', 'Sawangan', 3, 2, 105, 54, 'RUMAH' FROM dual UNION ALL
            SELECT 'SIM Grand Permata Tipe 70', 'Pondok Aren', 4, 3, 120, 140, 'RUMAH' FROM dual UNION ALL
            SELECT 'SIM Puri Asri Tipe 36', 'Cibinong', 2, 1, 60, 36, 'RUMAH' FROM dual UNION ALL
            SELECT 'SIM Taman Anggrek Tipe 45', 'Tambun Selatan', 2, 1, 84, 45, 'RUMAH' FROM dual UNION ALL
            SELECT 'SIM Bukit Cemara Tipe 60', 'Cibubur', 3, 2, 110, 60, 'RUMAH' FROM dual
        ) s
        WHERE s.name = p.name)
WHERE  p.name LIKE 'SIM %';

UPDATE gry_developers d
SET    email = LOWER(REPLACE(REPLACE(d.name, 'SIM PT ', ''), ' ', '')) || '@example.com',
       address = CASE d.name
                     WHEN 'SIM PT Griya Sejahtera'    THEN 'Jl. Melati Raya No. 1, Bekasi'
                     WHEN 'SIM PT Bumi Permata Indah' THEN 'Jl. Raya Sawangan Km. 2, Depok'
                     WHEN 'SIM PT Anggrek Land'       THEN 'Jl. Anggrek Indah No. 1, Bekasi'
                     ELSE 'Jl. Cakrawala No. 9, Bogor'
                 END,
       -- Satu PKS sengaja sudah lewat supaya O3 PKS_EXPIRED punya isi.
       pks_valid_until = CASE d.name
                             WHEN 'SIM PT Anggrek Land' THEN ADD_MONTHS(TRUNC(SYSDATE), -1)
                             ELSE ADD_MONTHS(TRUNC(SYSDATE), 12)
                         END
WHERE  d.name LIKE 'SIM PT %';

UPDATE gry_rates
SET    fixed_period_months = CASE rate_name
                                 WHEN 'SIM KPR Fixed 1 Tahun' THEN 12
                                 WHEN 'SIM KPR Fixed 3 Tahun' THEN 36
                                 WHEN 'SIM KPR Fixed 5 Tahun' THEN 60
                                 WHEN 'SIM Promo Akhir Tahun' THEN 24
                                 ELSE NULL
                             END
WHERE  rate_name LIKE 'SIM %';

-- 12-handoff mengisi produk aktif pertama sebagai default. Selama admin belum
-- pernah mengubah parameter (updated_by NULL), seed memakai Fixed 5 Tahun.
UPDATE gry_simulation_parameters
SET    preview_rates_id = (SELECT rates_id FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun')
WHERE  updated_by IS NULL
AND    EXISTS (SELECT 1 FROM gry_rates WHERE rate_name = 'SIM KPR Fixed 5 Tahun');


-- =============================================================================
-- 2. Data form pengajuan dan dokumen keempat
-- =============================================================================
UPDATE gry_applications a
SET    branches_id = CASE a.application_number
                         WHEN 'SIM-KPR-00003' THEN 3
                         WHEN 'SIM-KPR-00005' THEN 4
                         ELSE 1
                     END,
       dp_source = 'TABUNGAN',
       marital_status = CASE WHEN MOD(a.applications_id, 2) = 0 THEN 'MENIKAH' ELSE 'BELUM_MENIKAH' END,
       address = 'SIM Jl. Contoh No. ' || SUBSTR(a.application_number, -2) || ', Bekasi',
       company_name = CASE a.employment_status WHEN 'WIRASWASTA' THEN 'SIM Usaha Mandiri' ELSE 'SIM PT Sinar Nusantara' END,
       position = CASE a.employment_status WHEN 'WIRASWASTA' THEN 'Pemilik' ELSE 'Staf' END,
       statements_accepted = 1
WHERE  a.application_number LIKE 'SIM-KPR-%';

INSERT INTO gry_documents (applications_id, doc_type, file_url, file_name, file_size, mime_type,
        verification_status, verified_by, verified_at, uploaded_at)
SELECT a.applications_id, 'REKENING_KORAN',
       '/uploads/docs/' || LOWER(REPLACE(a.application_number, 'SIM-KPR-', 'sim-')) || '-rekening.pdf',
       'rekening-koran.pdf', 390000, 'application/pdf',
       CASE WHEN a.status = 'SUBMITTED' THEN 'PENDING' ELSE 'VERIFIED' END,
       CASE WHEN a.status = 'SUBMITTED' THEN NULL
            ELSE (SELECT app_users_id FROM gry_app_users WHERE email = 'staff1@example.com') END,
       CASE WHEN a.status = 'SUBMITTED' THEN NULL ELSE a.submitted_at + INTERVAL '1' DAY END,
       a.submitted_at + INTERVAL '1' HOUR
FROM   gry_applications a
WHERE  a.application_number LIKE 'SIM-KPR-%'
AND    NOT EXISTS (SELECT 1 FROM gry_documents d
                   WHERE  d.applications_id = a.applications_id
                   AND    d.doc_type = 'REKENING_KORAN');

-- Nama berkas asli untuk dokumen seed: bagian akhir file_url.
UPDATE gry_documents
SET    file_name = REGEXP_SUBSTR(file_url, '[^/]+$')
WHERE  file_name IS NULL;


-- =============================================================================
-- 3. SIM-KPR-00005: perlu perbaikan dokumen
-- =============================================================================
UPDATE gry_applications
SET    status = 'DOCUMENT_REVISION',
       revision_due_date = TRUNC(SYSDATE) + 5
WHERE  application_number = 'SIM-KPR-00005'
AND    status = 'DOCUMENT_VERIFICATION';

INSERT INTO gry_status_history (applications_id, from_status, to_status, changed_by, notes,
        changed_at, event, doc_type, actor_role)
SELECT a.applications_id, 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION',
       (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
       'SIM slip gaji buram, mohon unggah ulang', SYSTIMESTAMP - INTERVAL '2' DAY + INTERVAL '1' MINUTE,
       NULL, NULL, 'STAFF'
FROM   gry_applications a
WHERE  a.application_number = 'SIM-KPR-00005'
AND    a.status = 'DOCUMENT_REVISION'
AND    NOT EXISTS (SELECT 1 FROM gry_status_history h
                   WHERE  h.applications_id = a.applications_id
                   AND    h.to_status = 'DOCUMENT_REVISION');

INSERT INTO gry_revision_requests (applications_id, doc_type, reason, requested_by, requested_at)
SELECT a.applications_id, 'SLIP_GAJI',
       'SIM slip gaji buram dan nominal tidak terbaca, mohon unggah ulang berkas PDF asli.',
       (SELECT app_users_id FROM gry_app_users WHERE email = 'staff2@example.com'),
       SYSTIMESTAMP - INTERVAL '2' DAY
FROM   gry_applications a
WHERE  a.application_number = 'SIM-KPR-00005'
AND    NOT EXISTS (SELECT 1 FROM gry_revision_requests r WHERE r.applications_id = a.applications_id);


-- =============================================================================
-- 4. Plafon yang disetujui
-- =============================================================================
UPDATE gry_approvals v
SET    (approved_amount, approved_installment) = (
        SELECT a.loan_amount, a.monthly_installment
        FROM   gry_applications a WHERE a.applications_id = v.applications_id)
WHERE  v.action = 'APPROVE'
AND    v.approved_amount IS NULL;

-- =============================================================================
-- 5. Akun SIM: cabang petugas, cabang pilihan dan persetujuan data nasabah
--    (kolom dari auth/sql/01-users-handoff.sql). Hanya akun @example.com.
-- =============================================================================
UPDATE gry_app_users
SET    branches_id = CASE email WHEN 'staff1@example.com' THEN 1 ELSE 2 END
WHERE  role = 'STAFF' AND email LIKE '%@example.com' AND branches_id IS NULL;

-- Nasabah yang sudah mengajukan pasti pernah memberi persetujuan (I1 menolak
-- tanpa itu). Galih (belum pernah mengajukan) sengaja dibiarkan NULL supaya
-- alur C1 bisa dicoba.
UPDATE gry_app_users u
SET    data_consent_at = u.created_at,
       preferred_branches_id = 1
WHERE  u.role = 'NASABAH' AND u.email LIKE '%@example.com'
AND    u.data_consent_at IS NULL
AND    EXISTS (SELECT 1 FROM gry_applications a WHERE a.app_users_id = u.app_users_id);

COMMIT;
