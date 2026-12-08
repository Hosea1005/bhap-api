-- 10 Hapus kolom identitas lama di gry_app_users (dari skrip 08).
--
-- JALANKAN HANYA SETELAH:
--   1. 09-identitas-pemohon.sql sudah dijalankan, dan
--   2. bhap-api versi baru (membaca/menulis gry_applicant_identities) sudah
--      jalan dan detail pengajuan menampilkan identitas pemohon dengan benar.
--
-- Tidak bisa dibatalkan: data di kolom ini hilang. Skrip menolak berjalan
-- kalau ada data identitas di gry_app_users yang belum ada di tabel baru.
-- Aman dijalankan berkali-kali: kolom yang sudah tidak ada dilewati.

DECLARE
    v_ada      NUMBER;
    v_belum    NUMBER;

    PROCEDURE hapus(p_kolom VARCHAR2) IS
        v_kolom NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v_kolom
          FROM user_tab_columns
         WHERE table_name = 'GRY_APP_USERS' AND column_name = UPPER(p_kolom);
        IF v_kolom > 0 THEN
            EXECUTE IMMEDIATE 'ALTER TABLE gry_app_users DROP COLUMN ' || p_kolom;
        END IF;
    END;
BEGIN
    SELECT COUNT(*) INTO v_ada
      FROM user_tab_columns
     WHERE table_name = 'GRY_APP_USERS' AND column_name = 'KTP_EXTRACTED_AT';

    IF v_ada > 0 THEN
        EXECUTE IMMEDIATE q'[
            SELECT COUNT(*) FROM gry_app_users u
             WHERE (u.ktp_extracted_at IS NOT NULL OR u.npwp_extracted_at IS NOT NULL)
               AND NOT EXISTS (SELECT 1 FROM gry_applicant_identities i
                                WHERE i.app_users_id = u.app_users_id)]'
            INTO v_belum;
        IF v_belum > 0 THEN
            RAISE_APPLICATION_ERROR(-20001,
                v_belum || ' user punya data identitas yang belum tersalin. Jalankan 09-identitas-pemohon.sql dulu.');
        END IF;
    END IF;

    FOR k IN (SELECT column_value AS kolom FROM TABLE(sys.odcivarchar2list(
        'nik', 'ktp_name', 'place_of_birth', 'birth_date', 'gender', 'blood_type',
        'address', 'rt_rw', 'village', 'district', 'religion', 'marital_status',
        'occupation', 'nationality', 'ktp_valid_until', 'ktp_extracted_at',
        'npwp_number', 'npwp_name', 'npwp_extracted_at'))) LOOP
        hapus(k.kolom);
    END LOOP;
END;
/
