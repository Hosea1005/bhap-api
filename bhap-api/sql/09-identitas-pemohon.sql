-- 09 Data identitas pemohon (hasil ekstraksi KTP/NPWP) pindah ke tabel sendiri.
--
-- Kenapa: gry_app_users milik service auth (Java) -- satu-satunya yang boleh
-- menulis akun, password, peran, dan status aktif. Data KTP/NPWP dihasilkan
-- dan dipakai alur pengajuan KPR di bhap-api (Node), jadi tabelnya milik
-- bhap-api: gry_applicant_identities. Dengan begitu setiap tabel punya tepat
-- satu service penulis.
--
-- Aman dijalankan berkali-kali:
--   1. Tabel dibuat hanya kalau belum ada.
--   2. Data disalin dari kolom lama di gry_app_users (skrip 08) HANYA kalau
--      kolom itu ada, memakai MERGE sehingga baris yang sudah tersalin
--      diperbarui, bukan digandakan.
--   3. Kolom lama di gry_app_users TIDAK dihapus di sini. Setelah aplikasi
--      versi baru terbukti jalan, hapus dengan 10-hapus-identitas-lama.sql.
--
-- Semua kolom identitas boleh NULL. nik sengaja tidak UNIQUE: nilainya hasil
-- bacaan AI yang belum tentu benar.

DECLARE
    v_ada NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_ada FROM user_tables WHERE table_name = 'GRY_APPLICANT_IDENTITIES';
    IF v_ada = 0 THEN
        EXECUTE IMMEDIATE q'[
            CREATE TABLE gry_applicant_identities (
                app_users_id        NUMBER          NOT NULL,
                -- KTP
                nik                 VARCHAR2(16),
                ktp_name            VARCHAR2(150),
                place_of_birth      VARCHAR2(100),
                birth_date          DATE,
                gender              VARCHAR2(20),
                blood_type          VARCHAR2(5),
                address             VARCHAR2(300),
                rt_rw               VARCHAR2(10),
                village             VARCHAR2(100),
                district            VARCHAR2(100),
                religion            VARCHAR2(30),
                marital_status      VARCHAR2(30),
                occupation          VARCHAR2(100),
                nationality         VARCHAR2(30),
                ktp_valid_until     VARCHAR2(20),
                ktp_extracted_at    TIMESTAMP,
                -- NPWP
                npwp_number         VARCHAR2(25),
                npwp_name           VARCHAR2(150),
                npwp_extracted_at   TIMESTAMP,
                created_at          TIMESTAMP       DEFAULT SYSTIMESTAMP NOT NULL,
                updated_at          TIMESTAMP,
                CONSTRAINT pk_gry_applicant_identities PRIMARY KEY (app_users_id),
                CONSTRAINT fk_gry_applicant_identities_user FOREIGN KEY (app_users_id)
                    REFERENCES gry_app_users (app_users_id)
            )]';
    END IF;

    -- Salin dari kolom lama kalau skrip 08 pernah dijalankan.
    SELECT COUNT(*) INTO v_ada
      FROM user_tab_columns
     WHERE table_name = 'GRY_APP_USERS' AND column_name = 'KTP_EXTRACTED_AT';
    IF v_ada > 0 THEN
        EXECUTE IMMEDIATE q'[
            MERGE INTO gry_applicant_identities t
            USING (
                SELECT app_users_id, nik, ktp_name, place_of_birth, birth_date, gender,
                       blood_type, address, rt_rw, village, district, religion,
                       marital_status, occupation, nationality, ktp_valid_until,
                       ktp_extracted_at, npwp_number, npwp_name, npwp_extracted_at
                  FROM gry_app_users
                 WHERE ktp_extracted_at IS NOT NULL OR npwp_extracted_at IS NOT NULL
            ) s
            ON (t.app_users_id = s.app_users_id)
            WHEN MATCHED THEN UPDATE SET
                t.nik = s.nik, t.ktp_name = s.ktp_name, t.place_of_birth = s.place_of_birth,
                t.birth_date = s.birth_date, t.gender = s.gender, t.blood_type = s.blood_type,
                t.address = s.address, t.rt_rw = s.rt_rw, t.village = s.village,
                t.district = s.district, t.religion = s.religion,
                t.marital_status = s.marital_status, t.occupation = s.occupation,
                t.nationality = s.nationality, t.ktp_valid_until = s.ktp_valid_until,
                t.ktp_extracted_at = s.ktp_extracted_at, t.npwp_number = s.npwp_number,
                t.npwp_name = s.npwp_name, t.npwp_extracted_at = s.npwp_extracted_at,
                t.updated_at = SYSTIMESTAMP
            WHEN NOT MATCHED THEN INSERT (
                app_users_id, nik, ktp_name, place_of_birth, birth_date, gender,
                blood_type, address, rt_rw, village, district, religion,
                marital_status, occupation, nationality, ktp_valid_until,
                ktp_extracted_at, npwp_number, npwp_name, npwp_extracted_at
            ) VALUES (
                s.app_users_id, s.nik, s.ktp_name, s.place_of_birth, s.birth_date, s.gender,
                s.blood_type, s.address, s.rt_rw, s.village, s.district, s.religion,
                s.marital_status, s.occupation, s.nationality, s.ktp_valid_until,
                s.ktp_extracted_at, s.npwp_number, s.npwp_name, s.npwp_extracted_at
            )]';
        DBMS_OUTPUT.PUT_LINE('Disalin dari gry_app_users: ' || SQL%ROWCOUNT || ' baris');
    END IF;
END;
/

COMMIT;
