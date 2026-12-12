-- gry_app_users.phone disimpan terenkripsi oleh auth (FieldCrypto, AES-256-GCM).
-- Ciphertext lebih panjang dari nomor aslinya, jadi kolomnya diperlebar.
-- Nomor lama yang masih plaintext dienkripsi oleh auth sendiri saat start
-- (bhapi.api.auth.security.PiiBackfill), karena kuncinya ada di aplikasi.
--
-- Aman dijalankan berkali-kali.

DECLARE
    v_len NUMBER;
BEGIN
    SELECT data_length INTO v_len FROM user_tab_columns
     WHERE table_name = 'GRY_APP_USERS' AND column_name = 'PHONE';
    IF v_len < 1000 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE gry_app_users MODIFY (phone VARCHAR2(1000))';
    END IF;
END;
/

COMMIT;
