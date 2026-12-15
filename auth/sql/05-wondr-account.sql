-- =============================================================================
-- 05-wondr-account.sql -- Nomor rekening wondr nasabah (B3 accountMasked).
--
-- gry_app_users.account_number disimpan terenkripsi (enc:v1, FieldCrypto).
-- Nilai plaintext (mis. dari seed di bawah) dienkripsi auth sendiri saat start
-- (bhapi.api.auth.security.PiiBackfill), karena kuncinya ada di aplikasi.
-- GET /users/me/wondr-profile hanya mengirim versi tersamar (•••• 1234).
--
-- Idempoten: aman dijalankan ulang.
-- =============================================================================

DECLARE
    v_count NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_count FROM user_tab_columns
     WHERE table_name = 'GRY_APP_USERS' AND column_name = 'ACCOUNT_NUMBER';
    IF v_count = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE gry_app_users ADD (account_number VARCHAR2(1000))';
    END IF;
END;
/

COMMENT ON COLUMN gry_app_users.account_number IS 'Nomor rekening wondr nasabah, terenkripsi (enc:v1). Hanya versi tersamar yang keluar dari API.';

-- Data SIM: nomor rekening fiktif untuk nasabah contoh. Nasabah dicari lewat
-- nomor pengajuan SIM-nya karena email/nama di tabel ini sudah terenkripsi.
MERGE INTO gry_app_users u
USING (
    SELECT a.app_users_id, s.account_number
    FROM (
        SELECT 'SIM-KPR-00001' AS app_no, '1234567801' AS account_number FROM dual UNION ALL
        SELECT 'SIM-KPR-00002', '1234567802' FROM dual UNION ALL
        SELECT 'SIM-KPR-00003', '1234567803' FROM dual UNION ALL
        SELECT 'SIM-KPR-00004', '1234567804' FROM dual UNION ALL
        SELECT 'SIM-KPR-00005', '1234567805' FROM dual UNION ALL
        SELECT 'SIM-KPR-00006', '1234567806' FROM dual
    ) s
    JOIN gry_applications a ON a.application_number = s.app_no
) src
ON (u.app_users_id = src.app_users_id)
WHEN MATCHED THEN UPDATE SET u.account_number = src.account_number
    WHERE u.account_number IS NULL;

COMMIT;
