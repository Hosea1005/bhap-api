-- USANG: untuk database baru pakai 09-identitas-pemohon.sql. Dibiarkan sebagai
-- riwayat; kolom yang dibuatnya dipindah oleh 09 dan dihapus oleh 10.
-- 08 Kolom identitas di gry_app_users, diisi dari hasil ekstraksi KTP dan NPWP
-- (POST /applications/:id/documents/:docId/assist).
-- Aman dijalankan berkali-kali dan tidak menghapus data: kolom yang sudah ada
-- dilewati. Jalankan sendiri pada database yang sudah berisi, atau lewat
-- 00-run-all.sql saat membangun dari nol.
--
-- Semua kolom boleh NULL. nik sengaja tidak UNIQUE: nilainya hasil bacaan AI
-- yang belum tentu benar.

DECLARE
    PROCEDURE tambah(p_kolom VARCHAR2, p_tipe VARCHAR2) IS
        v_ada NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v_ada
          FROM user_tab_columns
         WHERE table_name = 'GRY_APP_USERS' AND column_name = UPPER(p_kolom);
        IF v_ada = 0 THEN
            EXECUTE IMMEDIATE 'ALTER TABLE gry_app_users ADD (' || p_kolom || ' ' || p_tipe || ')';
        END IF;
    END;
BEGIN
    -- KTP
    tambah('nik',              'VARCHAR2(16)');
    tambah('ktp_name',         'VARCHAR2(150)');
    tambah('place_of_birth',   'VARCHAR2(100)');
    tambah('birth_date',       'DATE');
    tambah('gender',           'VARCHAR2(20)');
    tambah('blood_type',       'VARCHAR2(5)');
    tambah('address',          'VARCHAR2(300)');
    tambah('rt_rw',            'VARCHAR2(10)');
    tambah('village',          'VARCHAR2(100)');
    tambah('district',         'VARCHAR2(100)');
    tambah('religion',         'VARCHAR2(30)');
    tambah('marital_status',   'VARCHAR2(30)');
    tambah('occupation',       'VARCHAR2(100)');
    tambah('nationality',      'VARCHAR2(30)');
    tambah('ktp_valid_until',  'VARCHAR2(20)');
    tambah('ktp_extracted_at', 'TIMESTAMP');
    -- NPWP
    tambah('npwp_number',       'VARCHAR2(25)');
    tambah('npwp_name',         'VARCHAR2(150)');
    tambah('npwp_extracted_at', 'TIMESTAMP');
END;
/
