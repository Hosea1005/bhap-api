-- =============================================================================
-- 03-push-channel.sql -- Saluran PUSH (Firebase Cloud Messaging) di gry_notifications.
--
-- Satu event application.status_changed kini bisa punya dua baris: EMAIL dan
-- PUSH. UNIQUE (event_id, channel) dari 01 sudah memisahkan keduanya, jadi
-- masing-masing tetap kebal terhadap event ganda.
--
--   channel          : 'EMAIL' atau 'PUSH'
--   recipient_email  : kosong untuk PUSH (penerimanya HP, bukan alamat email)
--   subject          : judul push untuk PUSH
--
-- Aman dijalankan berkali-kali.
-- =============================================================================

DECLARE
    v_nullable VARCHAR2(1);
    v_ada      NUMBER;
BEGIN
    SELECT nullable INTO v_nullable FROM user_tab_columns
     WHERE table_name = 'GRY_NOTIFICATIONS' AND column_name = 'RECIPIENT_EMAIL';
    IF v_nullable = 'N' THEN
        EXECUTE IMMEDIATE 'ALTER TABLE gry_notifications MODIFY (recipient_email NULL)';
    END IF;

    -- CHECK lama hanya mengizinkan EMAIL: ganti dengan versi yang memuat PUSH.
    SELECT COUNT(*) INTO v_ada FROM user_constraints
     WHERE table_name = 'GRY_NOTIFICATIONS' AND constraint_name = 'CK_GRY_NOTIFICATIONS_CHANNEL'
       AND search_condition_vc LIKE '%PUSH%';
    IF v_ada = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE gry_notifications DROP CONSTRAINT ck_gry_notifications_channel';
        EXECUTE IMMEDIATE q'[ALTER TABLE gry_notifications ADD CONSTRAINT ck_gry_notifications_channel
            CHECK (channel IN ('EMAIL', 'PUSH'))]';
    END IF;

    -- EMAIL wajib punya alamat (ter-mask); PUSH tidak.
    SELECT COUNT(*) INTO v_ada FROM user_constraints
     WHERE table_name = 'GRY_NOTIFICATIONS' AND constraint_name = 'CK_GRY_NOTIFICATIONS_RECIPIENT';
    IF v_ada = 0 THEN
        EXECUTE IMMEDIATE q'[ALTER TABLE gry_notifications ADD CONSTRAINT ck_gry_notifications_recipient
            CHECK (channel <> 'EMAIL' OR recipient_email IS NOT NULL)]';
    END IF;
END;
/

COMMENT ON COLUMN gry_notifications.channel IS 'EMAIL (SMTP) atau PUSH (Firebase Cloud Messaging). Satu baris per event per saluran.';
COMMENT ON COLUMN gry_notifications.recipient_email IS 'Email penerima ter-mask (b***@example.com). Kosong untuk PUSH.';
COMMENT ON COLUMN gry_notifications.subject IS 'Subjek email, atau judul push untuk PUSH.';
