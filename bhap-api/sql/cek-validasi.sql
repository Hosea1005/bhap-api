-- =============================================================================
-- cek-validasi.sql -- Memeriksa konsistensi data lewat view gry_cek_validasi.
-- Hanya membaca (tidak mengubah data); tidak termasuk 00-run-all.sql.
--
--   bash scripts/run-sql.sh bhap-api/sql/cek-validasi.sql
--
-- Hasil yang diharapkan: baris_bermasalah = 0 dan dua tabel di bawahnya kosong.
-- Arti setiap aturan ada di komentar view (20-role-pemutus-adk.sql).
-- =============================================================================
SET PAGESIZE 200
SET LINESIZE 200
COLUMN aturan FORMAT A50
COLUMN data FORMAT A40

PROMPT == Jumlah baris bermasalah
SELECT COUNT(*) AS baris_bermasalah FROM gry_cek_validasi;

PROMPT == Per aturan
SELECT aturan, COUNT(*) AS jumlah
FROM   gry_cek_validasi
GROUP  BY aturan
ORDER  BY jumlah DESC, aturan;

PROMPT == Rincian (maks. 100 baris)
SELECT aturan, data
FROM   gry_cek_validasi
ORDER  BY aturan, data
FETCH FIRST 100 ROWS ONLY;
