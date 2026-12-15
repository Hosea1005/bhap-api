-- =============================================================================
-- 16-fe-requests.sql -- Permintaan FE 15 Desember 2026 (16-permintaan-ke-be.md).
--
--   A1  gry_properties.unit_quota      jumlah unit yang dijual; NULL = tanpa batas.
--                                      Sisa unit = unit_quota - pengajuan APPROVED.
--   A2  latitude/longitude              di gry_properties dan gry_branches, untuk
--                                      jarak cabang ke rumah (GET /branches?propertiesId=).
--   B1  gry_app_confirmations           konfirmasi wondr SEBELUM pengajuan dibuat:
--                                      applications_id boleh NULL, pemiliknya
--                                      dicatat di app_users_id.
--   C1  gry_scores.breakdown_json       data SIM memakai bentuk yang sama dengan
--                                      kode scoring (dsr, employment, dp, tenure,
--                                      age, dsrRatio, dsrLimitPercent, overDsrLimit).
--   C2  gry_applicant_identities        NIK contoh untuk nasabah SIM (plaintext;
--                                      jalankan "npm run db:encrypt-pii" sesudahnya).
--   C3  gry_documents.file_url          dokumen SIM menunjuk kunci storage lokal
--                                      (nama berkas saja); berkasnya dibuat oleh
--                                      "npm run seed:files".
--
-- Idempoten: aman dijalankan ulang.
-- =============================================================================

CREATE OR REPLACE PROCEDURE gry_ddl_once (p_sql IN VARCHAR2) AUTHID CURRENT_USER AS
BEGIN
    EXECUTE IMMEDIATE p_sql;
EXCEPTION
    WHEN OTHERS THEN
        -- -955 objek sudah ada, -1408 kolom sudah terindeks,
        -- -1430 kolom sudah ada, -2264 nama constraint sudah dipakai,
        -- -2275 foreign key yang sama sudah ada
        IF SQLCODE IN (-955, -1408, -1430, -2264, -2275) THEN
            NULL;
        ELSE
            RAISE;
        END IF;
END;
/

BEGIN
    -- A1 kuota unit
    gry_ddl_once('ALTER TABLE gry_properties ADD (unit_quota NUMBER(6))');
    gry_ddl_once(q'[ALTER TABLE gry_properties ADD CONSTRAINT ck_gry_properties_quota CHECK
        (unit_quota IS NULL OR unit_quota >= 1)]');
    -- Hitung APPROVED per properti (sisa unit di daftar/detail dan saat approve).
    gry_ddl_once('CREATE INDEX ix_gry_applications_prop_status ON gry_applications (properties_id, status)');

    -- A2 koordinat (derajat desimal WGS84)
    gry_ddl_once('ALTER TABLE gry_properties ADD (latitude NUMBER(9,6))');
    gry_ddl_once('ALTER TABLE gry_properties ADD (longitude NUMBER(9,6))');
    gry_ddl_once(q'[ALTER TABLE gry_properties ADD CONSTRAINT ck_gry_properties_geo CHECK
        ((latitude IS NULL AND longitude IS NULL)
         OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))]');
    gry_ddl_once('ALTER TABLE gry_branches ADD (latitude NUMBER(9,6))');
    gry_ddl_once('ALTER TABLE gry_branches ADD (longitude NUMBER(9,6))');
    gry_ddl_once(q'[ALTER TABLE gry_branches ADD CONSTRAINT ck_gry_branches_geo CHECK
        ((latitude IS NULL AND longitude IS NULL)
         OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))]');

    -- B1 konfirmasi sebelum pengajuan
    gry_ddl_once('ALTER TABLE gry_app_confirmations ADD (app_users_id NUMBER)');
    gry_ddl_once(q'[ALTER TABLE gry_app_confirmations ADD CONSTRAINT fk_gry_app_confirmations_user
        FOREIGN KEY (app_users_id) REFERENCES gry_app_users (app_users_id)]');
    gry_ddl_once('CREATE INDEX ix_gry_app_confirmations_user ON gry_app_confirmations (app_users_id, status)');
END;
/

-- Pemilik konfirmasi lama = pemilik pengajuannya.
UPDATE gry_app_confirmations c
SET    app_users_id = (SELECT a.app_users_id FROM gry_applications a
                       WHERE  a.applications_id = c.applications_id)
WHERE  c.app_users_id IS NULL;

-- app_users_id wajib, applications_id boleh kosong (belum dipakai pengajuan).
DECLARE
    PROCEDURE set_nullable (p_column VARCHAR2, p_nullable VARCHAR2) IS
        v_now VARCHAR2(1);
    BEGIN
        SELECT nullable INTO v_now FROM user_tab_columns
         WHERE table_name = 'GRY_APP_CONFIRMATIONS' AND column_name = p_column;
        IF v_now <> p_nullable THEN
            EXECUTE IMMEDIATE 'ALTER TABLE gry_app_confirmations MODIFY (' || p_column
                || CASE p_nullable WHEN 'Y' THEN ' NULL)' ELSE ' NOT NULL)' END;
        END IF;
    END;
BEGIN
    set_nullable('APP_USERS_ID', 'N');
    set_nullable('APPLICATIONS_ID', 'Y');
END;
/

DROP PROCEDURE gry_ddl_once;

COMMENT ON COLUMN gry_properties.unit_quota IS 'Jumlah unit yang dijual. NULL = tanpa batas. Sisa = unit_quota - pengajuan APPROVED.';
COMMENT ON COLUMN gry_properties.latitude IS 'Lintang lokasi properti (WGS84, derajat desimal).';
COMMENT ON COLUMN gry_properties.longitude IS 'Bujur lokasi properti (WGS84, derajat desimal).';
COMMENT ON COLUMN gry_branches.latitude IS 'Lintang kantor cabang (WGS84, derajat desimal).';
COMMENT ON COLUMN gry_branches.longitude IS 'Bujur kantor cabang (WGS84, derajat desimal).';
COMMENT ON COLUMN gry_app_confirmations.app_users_id IS 'Nasabah pemilik konfirmasi.';
COMMENT ON COLUMN gry_app_confirmations.applications_id IS 'Pengajuan yang memakai konfirmasi ini. NULL = konfirmasi sebelum pengajuan yang belum dipakai.';

-- =============================================================================
-- Data SIM. Hanya baris SIM, dicari lewat nama. Koordinat perkiraan.
-- =============================================================================

MERGE INTO gry_properties p
USING (
    SELECT 'SIM Cluster Harmoni Tipe 36' AS name, 10 AS quota, -6.238300 AS lat, 106.975600 AS lng FROM dual UNION ALL
    SELECT 'SIM Cluster Harmoni Tipe 45', 5,    -6.239000, 106.977000 FROM dual UNION ALL
    SELECT 'SIM Green Valley Tipe 54',    3,    -6.402500, 106.794200 FROM dual UNION ALL
    SELECT 'SIM Grand Permata Tipe 70',   NULL, -6.292500, 106.665000 FROM dual UNION ALL
    SELECT 'SIM Puri Asri Tipe 36',       1,    -6.595000, 106.816600 FROM dual UNION ALL
    SELECT 'SIM Taman Anggrek Tipe 45',   NULL, -6.260000, 107.000000 FROM dual UNION ALL
    SELECT 'SIM Bukit Cemara Tipe 60',    8,    -6.390000, 106.820000 FROM dual
) s
ON (p.name = s.name)
WHEN MATCHED THEN UPDATE SET
    p.unit_quota = s.quota,
    p.latitude   = s.lat,
    p.longitude  = s.lng;

MERGE INTO gry_branches b
USING (
    SELECT 'KC Bekasi (dummy)' AS name, -6.248600 AS lat, 106.991900 AS lng FROM dual UNION ALL
    SELECT 'KC Bekasi Timur (dummy)',   -6.245600, 107.017000 FROM dual UNION ALL
    SELECT 'KC Cikarang (dummy)',       -6.261500, 107.153000 FROM dual UNION ALL
    SELECT 'KC Jakarta Kota (dummy)',   -6.135200, 106.813300 FROM dual UNION ALL
    SELECT 'KC Bandung (dummy)',        -6.921900, 107.607100 FROM dual UNION ALL
    SELECT 'KC Surabaya (dummy)',       -7.265000, 112.745000 FROM dual
) s
ON (b.name = s.name)
WHEN MATCHED THEN UPDATE SET
    b.latitude  = s.lat,
    b.longitude = s.lng;

-- C1: bentuk breakdown sama dengan src/rules/creditScoring.js (poin per komponen).
UPDATE gry_scores s
SET    s.breakdown_json = CASE (SELECT a.application_number FROM gry_applications a
                                WHERE  a.applications_id = s.applications_id)
           WHEN 'SIM-KPR-00001' THEN
               '{"dsr":30,"employment":20,"dp":16,"tenure":12,"age":10,'
               || '"dsrRatio":35.7,"dsrLimitPercent":40,"overDsrLimit":false}'
           WHEN 'SIM-KPR-00002' THEN
               '{"dsr":27,"employment":20,"dp":12,"tenure":7,"age":10,'
               || '"dsrRatio":38.6,"dsrLimitPercent":40,"overDsrLimit":false}'
           WHEN 'SIM-KPR-00003' THEN
               '{"dsr":0,"employment":12,"dp":10,"tenure":5,"age":10,'
               || '"dsrRatio":93,"dsrLimitPercent":40,"overDsrLimit":true}'
       END
WHERE  s.applications_id IN (SELECT a.applications_id FROM gry_applications a
                             WHERE  a.application_number IN ('SIM-KPR-00001', 'SIM-KPR-00002', 'SIM-KPR-00003'))
AND    s.breakdown_json NOT LIKE '%"employment"%';

-- C2: identitas KTP contoh (NIK fiktif) untuk nasabah SIM yang belum punya.
-- Nasabah dicari lewat nomor pengajuan SIM-nya: email/nama di gry_app_users
-- sudah terenkripsi, jadi tidak bisa dicocokkan di SQL.
-- Ditulis plaintext; "npm run db:encrypt-pii" mengenkripsinya (idempoten).
MERGE INTO gry_applicant_identities i
USING (
    SELECT a.app_users_id, s.nik, s.ktp_name, s.address, s.rt_rw, s.village, s.district, s.marital
    FROM (
        SELECT 'SIM-KPR-00001' AS app_no, '3275010101900001' AS nik, 'ANDI PRATAMA' AS ktp_name,
               'JL. MELATI RAYA NO. 10' AS address, '003/005' AS rt_rw, 'MARGAHAYU' AS village,
               'BEKASI TIMUR' AS district, 'KAWIN' AS marital FROM dual UNION ALL
        SELECT 'SIM-KPR-00002', '3275014507950002', 'SITI RAHMAWATI', 'JL. KENARI NO. 4', '002/007',
               'JAKA SETIA', 'BEKASI SELATAN', 'BELUM KAWIN' FROM dual UNION ALL
        SELECT 'SIM-KPR-00003', '3276011203850003', 'BUDI HARTONO', 'JL. MARGONDA NO. 21', '001/004',
               'KEMIRI MUKA', 'BEJI', 'KAWIN' FROM dual UNION ALL
        SELECT 'SIM-KPR-00004', '3674015808920004', 'DEWI LESTARI', 'JL. PAHLAWAN SERIBU NO. 8', '004/002',
               'LENGKONG GUDANG', 'SERPONG', 'BELUM KAWIN' FROM dual UNION ALL
        SELECT 'SIM-KPR-00005', '3271012209960005', 'RIZKY RAMADHAN', 'JL. PAJAJARAN NO. 15', '005/001',
               'BANTARJATI', 'BOGOR UTARA', 'BELUM KAWIN' FROM dual UNION ALL
        SELECT 'SIM-KPR-00006', '3275016106910006', 'FITRI HANDAYANI', 'JL. CEMPAKA NO. 2', '006/003',
               'PEKAYON JAYA', 'BEKASI SELATAN', 'KAWIN' FROM dual
    ) s
    JOIN gry_applications a ON a.application_number = s.app_no
) src
ON (i.app_users_id = src.app_users_id)
WHEN NOT MATCHED THEN INSERT
    (app_users_id, nik, ktp_name, address, rt_rw, village, district, marital_status, nationality, ktp_extracted_at)
VALUES
    (src.app_users_id, src.nik, src.ktp_name, src.address, src.rt_rw, src.village, src.district, src.marital,
     'WNI', SYSTIMESTAMP);

-- C3: dokumen dan foto SIM menunjuk kunci storage (nama berkas), bukan path
-- /uploads/... yang tidak pernah ada di disk. Berkas placeholder dibuat oleh
-- "npm run seed:files" (PDF untuk application/pdf, PNG untuk gambar), jadi
-- gambar SIM diganti menjadi .png / image/png.
UPDATE gry_documents
SET    file_url  = REGEXP_REPLACE(REGEXP_SUBSTR(file_url, '[^/]+$'), '\.jpe?g$', '.png'),
       file_name = REGEXP_REPLACE(file_name, '\.jpe?g$', '.png'),
       mime_type = CASE WHEN mime_type = 'image/jpeg' THEN 'image/png' ELSE mime_type END
WHERE  file_url LIKE '/uploads/docs/%';

UPDATE gry_property_images
SET    url = REGEXP_REPLACE(REGEXP_SUBSTR(url, '[^/]+$'), '\.jpe?g$', '.png')
WHERE  url LIKE '/uploads/properties/%';

COMMIT;
