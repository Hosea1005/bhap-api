-- =============================================================================
-- 17-developer-profile.sql -- Profil developer (21 Desember 2026).
--
--   gry_developers.description   deskripsi perusahaan, tampil di E1 dan F2.
--   gry_developers.logo_key      kunci berkas logo di storage (bukan URL).
--                                Diisi lewat POST /developers/{id}/logo.
--
-- WAJIB dijalankan sebelum bhap-api versi ini menyala: endpoint developer dan
-- detail properti membaca kedua kolom ini. Idempoten: aman dijalankan ulang.
-- =============================================================================

CREATE OR REPLACE PROCEDURE gry_ddl_once (p_sql IN VARCHAR2) AUTHID CURRENT_USER AS
BEGIN
    EXECUTE IMMEDIATE p_sql;
EXCEPTION
    WHEN OTHERS THEN
        -- -1430 kolom sudah ada
        IF SQLCODE = -1430 THEN
            NULL;
        ELSE
            RAISE;
        END IF;
END;
/

BEGIN
    gry_ddl_once('ALTER TABLE gry_developers ADD (description VARCHAR2(2000 CHAR))');
    gry_ddl_once('ALTER TABLE gry_developers ADD (logo_key VARCHAR2(500))');
END;
/

DROP PROCEDURE gry_ddl_once;

COMMENT ON COLUMN gry_developers.description IS 'Deskripsi singkat perusahaan, ditampilkan ke nasabah.';
COMMENT ON COLUMN gry_developers.logo_key IS 'Kunci berkas logo di storage. NULL = belum ada logo.';

-- Deskripsi developer SIM yang belum punya.
UPDATE gry_developers
SET    description = 'SIM developer contoh untuk pengujian. Bukan perusahaan sungguhan.'
WHERE  name LIKE 'SIM %'
AND    description IS NULL;

COMMIT;
