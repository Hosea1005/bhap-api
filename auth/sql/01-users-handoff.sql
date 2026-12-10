-- 01 Kolom gry_app_users untuk API Handoff BHAP (B1-B7, C1).
--
-- gry_app_users milik service auth (satu-satunya penulis), jadi kolomnya
-- ditambahkan di sini, bukan di bhap-api/sql/12-handoff.sql. bhap-api hanya
-- membaca data_consent_at dan branches_id.
--
--   data_consent_at        C1: kapan nasabah setuju berbagi data wondr -> BHAP.
--                          NULL = belum / dicabut.
--   preferred_branches_id  B2: cabang pilihan nasabah.
--   branches_id            B6/B7: cabang tempat petugas bertugas.
--   last_login_at          B4: diisi setiap login berhasil.
--   invitation_status      B6: PENDING untuk akun undangan, ACCEPTED sesudah
--                          kata sandi ditetapkan. NULL untuk akun lama / nasabah.
--
-- Butuh gry_branches (bhap-api/sql/12-handoff.sql). Urutan di
-- bhap-api/sql/00-run-all.sql: sesudah 12-handoff.sql.
-- Aman dijalankan berkali-kali.

-- AUTHID CURRENT_USER: hak CREATE TABLE dsb. sering diberikan lewat role,
-- dan role tidak berlaku di prosedur definer-rights (ORA-01031).
CREATE OR REPLACE PROCEDURE gry_ddl_once (p_sql IN VARCHAR2) AUTHID CURRENT_USER AS
BEGIN
    EXECUTE IMMEDIATE p_sql;
EXCEPTION
    WHEN OTHERS THEN
        -- objek/kolom/constraint/index sudah ada
        IF SQLCODE IN (-955, -1430, -2260, -2261, -2264, -2275, -1408) THEN
            NULL;
        ELSE
            RAISE;
        END IF;
END;
/

BEGIN
    gry_ddl_once('ALTER TABLE gry_app_users ADD (data_consent_at TIMESTAMP)');
    gry_ddl_once('ALTER TABLE gry_app_users ADD (preferred_branches_id NUMBER)');
    gry_ddl_once('ALTER TABLE gry_app_users ADD (branches_id NUMBER)');
    gry_ddl_once('ALTER TABLE gry_app_users ADD (last_login_at TIMESTAMP)');
    gry_ddl_once('ALTER TABLE gry_app_users ADD (invitation_status VARCHAR2(10))');

    gry_ddl_once(q'[ALTER TABLE gry_app_users ADD CONSTRAINT ck_gry_app_users_invite
        CHECK (invitation_status IS NULL OR invitation_status IN ('PENDING', 'ACCEPTED'))]');
    gry_ddl_once('ALTER TABLE gry_app_users ADD CONSTRAINT fk_gry_app_users_pref_branch
        FOREIGN KEY (preferred_branches_id) REFERENCES gry_branches (branches_id)');
    gry_ddl_once('ALTER TABLE gry_app_users ADD CONSTRAINT fk_gry_app_users_branch
        FOREIGN KEY (branches_id) REFERENCES gry_branches (branches_id)');

    -- FK tanpa index membuat DELETE/UPDATE di gry_branches mengunci tabel anak.
    gry_ddl_once('CREATE INDEX ix_gry_app_users_pref_branch ON gry_app_users (preferred_branches_id)');
    gry_ddl_once('CREATE INDEX ix_gry_app_users_branch ON gry_app_users (branches_id)');
END;
/

COMMENT ON COLUMN gry_app_users.data_consent_at IS 'C1: waktu nasabah menyetujui berbagi data wondr ke BHAP; NULL = belum/dicabut.';
COMMENT ON COLUMN gry_app_users.preferred_branches_id IS 'B2: cabang pilihan nasabah.';
COMMENT ON COLUMN gry_app_users.branches_id IS 'B6/B7: cabang tugas petugas (STAFF).';
COMMENT ON COLUMN gry_app_users.last_login_at IS 'B4: login berhasil terakhir.';
COMMENT ON COLUMN gry_app_users.invitation_status IS 'B6: PENDING/ACCEPTED untuk akun undangan; NULL untuk akun biasa.';

-- Prosedur bantu hanya untuk skrip ini.
DROP PROCEDURE gry_ddl_once;
