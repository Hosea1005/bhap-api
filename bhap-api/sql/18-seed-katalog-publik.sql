-- =============================================================================
-- 18-seed-katalog-publik.sql -- Developer dan properti asli dari sumber publik.
--
-- Diakses 21 Desember 2026. Harga adalah harga "mulai dari" yang tertulis di
-- sumber pada saat itu, bukan penawaran, dan bisa sudah berubah.
--
-- Batasan:
--   * Kolom yang tidak tertulis di sumber dibiarkan NULL, tidak ditebak
--     (contact_person, email, sertifikat, listrik, kuota, foto, logo).
--   * pks_valid_until NULL: keberadaan di tabel ini BUKAN pernyataan bahwa
--     developer bekerja sama dengan bank.
--   * Koordinat = titik KAWASAN dari Wikipedia, bukan titik rumah. Tipe di
--     kawasan yang sama berbagi satu titik.
--   * Data nasabah tetap fiktif (02-seed.sql): data pribadi orang sungguhan
--     tidak boleh dipakai untuk seed (UU PDP).
--   * Cabang tetap "(dummy)" dan bunga tetap SIM: sumber resmi BNI tidak bisa
--     diakses untuk diverifikasi.
--
-- Sumber:
--   Summarecon : summarecon.com/contact, id.wikipedia.org/wiki/Summarecon_Agung,
--                rumah123.com/perumahan-baru/properti/bekasi/summarecon-bekasi/nps1788
--   Ciputra    : ciputradevelopment.com/contact, id.wikipedia.org/wiki/Ciputra_Development,
--                brosur Bukit Meranti lewat cuplikan pencarian (berkas PDF-nya
--                sudah tidak bisa dibuka, jadi harga ini paling lemah)
--   Sinar Mas  : sinarmasland.com/contact-us, id.wikipedia.org/wiki/Sinar_Mas_Land,
--                sinarmasland.com/news/rumah-baru-di-bsd-city-dengan-harga-under-2-m
--   Paramount  : paramount-land.com, .../project/amarillo-village, .../project/magnolia
--   Koordinat  : Wikipedia Summarecon_Mall_Bekasi, CitraIndah_City_Jonggol,
--                BSD_City, Gading_Serpong
--
-- Prasyarat: 12, 15, 16, 17. Idempoten: dicocokkan lewat nama dan hanya
-- menambah yang belum ada, jadi perubahan dari admin tidak tertimpa.
-- =============================================================================

MERGE INTO gry_developers d
USING (
    SELECT 'PT Summarecon Agung Tbk' AS name, '+62214714567' AS phone, CAST(NULL AS VARCHAR2(150)) AS email,
           'Plaza Summarecon, Jl. Perintis Kemerdekaan No. 42, Kayu Putih, Jakarta Timur 13210' AS address,
           'Pengembang kota terpadu yang berdiri sejak 1975. Kawasannya antara lain Summarecon Kelapa Gading, Serpong, Bekasi, Bandung, dan Bogor.' AS description
    FROM dual UNION ALL
    SELECT 'PT Ciputra Development Tbk', '+622129885858', NULL,
           'Ciputra World 1, DBS Bank Tower Lt. 39, Jl. Prof. Dr. Satrio Kav. 3-5, Jakarta 12940',
           'Pengembang properti yang berdiri sejak 1981 dan tercatat di Bursa Efek Indonesia (CTRA). Proyeknya antara lain Ciputra World Jakarta dan CitraIndah City Jonggol.'
    FROM dual UNION ALL
    SELECT 'Sinar Mas Land', '+622150368368', NULL,
           'Sinar Mas Land Plaza, Jl. Grand Boulevard BSD City, Sampora, Cisauk, Tangerang, Banten 15345',
           'Pengembang properti dengan proyek antara lain BSD City, Kota Deltamas, Kota Wisata, dan Grand Wisata Bekasi.'
    FROM dual UNION ALL
    SELECT 'PT Paramount Enterprise International', '+622154200999', 'digitalcare@paramount-land.com',
           'Paramount Plaza, Jl. Gading Serpong Boulevard Kav. 1, Gading Serpong, Tangerang 15810',
           'Pengembang Paramount Land dengan proyek Paramount Gading Serpong, Paramount Petals, dan Paramount Village Semarang.'
    FROM dual
) s
ON (d.name = s.name)
WHEN NOT MATCHED THEN
    INSERT (name, phone, email, address, description)
    VALUES (s.name, s.phone, s.email, s.address, s.description);

MERGE INTO gry_properties p
USING (
    SELECT d.developers_id, x.*
    FROM (
        SELECT 'PT Summarecon Agung Tbk' AS developer, 'Summarecon Bekasi - Tipe Lime' AS name,
               930000000 AS price, 'Bekasi Utara' AS area, 'Bekasi' AS city, 'Jawa Barat' AS province,
               'Summarecon Bekasi, Bekasi Utara, Bekasi' AS address,
               CAST(NULL AS NUMBER) AS bedrooms, CAST(NULL AS NUMBER) AS bathrooms, 54 AS land_area, 55 AS building_area,
               -6.226085 AS latitude, 107.001022 AS longitude,
               'Rumah di kawasan Summarecon Bekasi, dikembangkan bersama Sumitomo Forestry. Harga mulai dari, per 11 Juni 2026.' AS description
        FROM dual UNION ALL
        SELECT 'PT Ciputra Development Tbk', 'CitraIndah City - Bukit Meranti 1',
               240000000, 'Jonggol', 'Bogor', 'Jawa Barat', 'CitraIndah City, Jonggol, Bogor',
               NULL, NULL, 60, 22, -6.439579, 107.049714,
               'Rumah di kota mandiri CitraIndah City Jonggol. Harga mulai dari menurut brosur pengembang, dapat berubah.'
        FROM dual UNION ALL
        SELECT 'PT Ciputra Development Tbk', 'CitraIndah City - Bukit Meranti 2',
               274000000, 'Jonggol', 'Bogor', 'Jawa Barat', 'CitraIndah City, Jonggol, Bogor',
               NULL, NULL, 60, 30, -6.439579, 107.049714,
               'Rumah di kota mandiri CitraIndah City Jonggol. Harga mulai dari menurut brosur pengembang, dapat berubah.'
        FROM dual UNION ALL
        -- Luas tanah = 6,5 x 12 m. Harga di sumber tertulis "Rp1,9 miliaran".
        SELECT 'Sinar Mas Land', 'BSD City - Terravia Castilo 6,5 x 12',
               1900000000, 'BSD City', 'Tangerang', 'Banten', 'Terravia, BSD City, Tangerang',
               3, 3, 78, NULL, -6.300560, 106.652220,
               'Rumah 3 kamar tidur dengan carport dua mobil, panel surya, dan smart door lock. Harga sekitar Rp1,9 miliaran, dapat berubah.'
        FROM dual UNION ALL
        SELECT 'PT Paramount Enterprise International', 'Amarillo Village - Tipe L4',
               1025900000, 'Gading Serpong', 'Tangerang', 'Banten', 'Amarillo Village, Paramount Gading Serpong, Tangerang',
               2, 2, 32, 41, -6.243000, 106.629000,
               'Rumah 2 lantai ukuran 4 x 8 m dengan carport. Harga dari situs pengembang, dapat berubah.'
        FROM dual UNION ALL
        SELECT 'PT Paramount Enterprise International', 'Amarillo Village - Tipe L5',
               1250600000, 'Gading Serpong', 'Tangerang', 'Banten', 'Amarillo Village, Paramount Gading Serpong, Tangerang',
               3, 3, 40, 53, -6.243000, 106.629000,
               'Rumah 3 lantai ukuran 5 x 8 m dengan carport. Harga dari situs pengembang, dapat berubah.'
        FROM dual UNION ALL
        SELECT 'PT Paramount Enterprise International', 'Magnolia - Tipe L8 x 17+',
               5158000000, 'Gading Serpong', 'Tangerang', 'Banten', 'Magnolia, Paramount Gading Serpong, Tangerang',
               3, 2, 236, 116, -6.243000, 106.629000,
               'Rumah 2 lantai bergaya modern klasik. Harga dari situs pengembang, dapat berubah.'
        FROM dual
    ) x
    JOIN gry_developers d ON d.name = x.developer
) s
ON (p.name = s.name AND p.developers_id = s.developers_id)
WHEN NOT MATCHED THEN
    INSERT (developers_id, name, price, address, area, city, province, description, bedrooms, bathrooms,
            land_area, building_area, type, status, latitude, longitude)
    VALUES (s.developers_id, s.name, s.price, s.address, s.area, s.city, s.province, s.description, s.bedrooms, s.bathrooms,
            s.land_area, s.building_area, 'RUMAH', 'AVAILABLE', s.latitude, s.longitude);

COMMIT;

SELECT d.name AS developer, COUNT(p.properties_id) AS properti
FROM   gry_developers d
LEFT   JOIN gry_properties p ON p.developers_id = d.developers_id
WHERE  d.name IN ('PT Summarecon Agung Tbk', 'PT Ciputra Development Tbk', 'Sinar Mas Land',
                  'PT Paramount Enterprise International')
GROUP  BY d.name
ORDER  BY d.name;
