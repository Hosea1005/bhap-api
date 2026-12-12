-- Nama dan email di gry_app_users disimpan terenkripsi oleh auth (FieldCrypto).
--
-- Ciphertext selalu berbeda walau isinya sama, jadi login, cek email ganda,
-- dan UNIQUE pindah ke email_hash: blind index HMAC-SHA256 dari email yang
-- dinormalkan (trim + huruf kecil). Isi kolom lama dienkripsi dan email_hash
-- diisi oleh auth sendiri saat start (bhapi.api.auth.security.PiiBackfill),
-- karena kuncinya ada di aplikasi.
--
-- Jalankan dengan auth BERHENTI, lalu start auth. Aman dijalankan berkali-kali.

DECLARE
    PROCEDURE run_once(p_sql VARCHAR2, p_ignore NUMBER) IS
    BEGIN
        EXECUTE IMMEDIATE p_sql;
    EXCEPTION
        WHEN OTHERS THEN
            IF SQLCODE != p_ignore THEN RAISE; END IF;
    END;
BEGIN
    -- ORA-01430: kolom sudah ada.
    run_once('ALTER TABLE gry_app_users ADD (email_hash VARCHAR2(64))', -1430);

    FOR c IN (SELECT column_name, data_length FROM user_tab_columns
               WHERE table_name = 'GRY_APP_USERS' AND column_name IN ('NAME', 'EMAIL')) LOOP
        IF c.data_length < 1000 THEN
            EXECUTE IMMEDIATE 'ALTER TABLE gry_app_users MODIFY (' || c.column_name || ' VARCHAR2(1000))';
        END IF;
    END LOOP;

    -- UNIQUE pada ciphertext tidak berarti apa-apa; pindah ke email_hash.
    -- ORA-02443: constraint tidak ada. ORA-02261/ORA-02275: sudah ada.
    run_once('ALTER TABLE gry_app_users DROP CONSTRAINT uq_gry_app_users_email', -2443);
    run_once('ALTER TABLE gry_app_users ADD CONSTRAINT uq_gry_app_users_email_hash UNIQUE (email_hash)', -2261);
END;
/

COMMIT;
