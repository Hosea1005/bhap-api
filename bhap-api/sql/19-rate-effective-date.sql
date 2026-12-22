-- =============================================================================
-- 19-rate-effective-date.sql -- Tanggal berlaku produk bunga tanpa jam (22 Desember 2026).
--
-- Temuan uji UI ADM-025: produk bunga yang dibuat tanpa effectiveDate memakai
-- DEFAULT SYSDATE, yang ikut menyimpan jam (mis. 22-12-2026 09:44). G1
-- (GET /rates) lalu menganggapnya belum berlaku sampai besok.
--
-- bhap-api versi ini sudah mengisi tanggal WIB hari ini dan memfilter
-- "< besok", jadi file ini hanya merapikan data lama dan DEFAULT kolom untuk
-- INSERT di luar aplikasi. Tidak wajib sebelum bhap-api menyala.
-- Idempoten: aman dijalankan ulang.
-- =============================================================================

ALTER TABLE gry_rates MODIFY (effective_date DEFAULT TRUNC(SYSDATE));

UPDATE gry_rates
SET    effective_date = TRUNC(effective_date)
WHERE  effective_date <> TRUNC(effective_date);

COMMIT;

SELECT rates_id, rate_name, TO_CHAR(effective_date, 'YYYY-MM-DD HH24:MI') AS effective_date, is_active
FROM   gry_rates
ORDER  BY rates_id;
