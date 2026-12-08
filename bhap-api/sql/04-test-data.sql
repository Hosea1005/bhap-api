-- 04 Test data untuk optimasi (Lab sesi 23)
-- Tabel transaksi utama : GRY_APPLICATIONS, 50.000 baris berpenanda UJI.
-- Disebar ke 500 akun nasabah test (±100 pengajuan per akun) supaya optimizer
-- punya alasan memakai index pada query utama.
--
-- Parent test dipisah seluruhnya (developer, properti, produk bunga, akun) sehingga
-- laporan data SIM tidak berubah. Semua constraint tetap berlaku.
-- Dijalankan sesudah 02-seed.sql. File 02 mengosongkan tabel lebih dulu, jadi
-- urutan 01 -> 02 -> 04 aman dijalankan berulang.


-- =============================================================================
-- 1. Parent test
-- =============================================================================

-- 500 akun nasabah test
INSERT INTO gry_app_users (name, email, password_hash, role)
SELECT 'UJI Nasabah ' || LPAD(LEVEL, 4, '0'),
       'uji' || LPAD(LEVEL, 4, '0') || '@example.com',
       'HASH-SIMULASI-BUKAN-PASSWORD',
       'NASABAH'
FROM   dual
CONNECT BY LEVEL <= 500;

-- 1 developer test
INSERT INTO gry_developers (name, contact_person)
VALUES ('UJI Developer', 'UJI Kontak');

-- 20 properti test, harga Rp420 juta s.d. Rp800 juta
INSERT INTO gry_properties (developers_id, name, price, city, province)
SELECT d.developers_id,
       'UJI Properti ' || LPAD(n.lvl, 2, '0'),
       400000000 + n.lvl * 20000000,
       'Kota Uji',
       'Provinsi Uji'
FROM   (SELECT LEVEL AS lvl FROM dual CONNECT BY LEVEL <= 20) n
CROSS  JOIN gry_developers d
WHERE  d.name = 'UJI Developer';

-- 1 produk bunga test
INSERT INTO gry_rates (rate_name, interest_rate, min_tenor_months, max_tenor_months)
VALUES ('UJI Rate', 8.00, 12, 360);


-- =============================================================================
-- 2. 50.000 pengajuan test
--    - pinjaman = harga x 80% (DP 20%)
--    - cicilan  = rumus anuitas
--    - waktu    = tersebar 455 hari mulai 2025-01-01
--    - decided_at hanya terisi untuk APPROVED dan REJECTED
-- =============================================================================
INSERT INTO gry_applications (application_number, app_users_id, properties_id, rates_id,
        loan_amount, tenor_months, dp_percentage,
        property_price_snapshot, interest_rate_snapshot, monthly_installment,
        monthly_income, existing_installment, birth_date,
        employment_status, employment_duration_months, status, submitted_at, decided_at)
SELECT 'UJI-' || LPAD(x.lvl, 6, '0'),
       x.app_users_id,
       x.properties_id,
       x.rates_id,
       x.price * 0.8,
       x.tenor,
       20,
       x.price,
       x.interest_rate,
       ROUND(x.price * 0.8 * (x.interest_rate / 1200)
             / (1 - POWER(1 + x.interest_rate / 1200, -x.tenor))),
       25000000,
       0,
       DATE '1980-01-01' + MOD(x.lvl, 7000),
       DECODE(MOD(x.lvl, 4), 0, 'KARYAWAN_TETAP', 1, 'KARYAWAN_KONTRAK',
                             2, 'WIRASWASTA', 'PROFESIONAL'),
       12 + MOD(x.lvl, 180),
       x.status,
       x.submitted_at,
       CASE WHEN x.status IN ('APPROVED', 'REJECTED')
            THEN x.submitted_at + NUMTODSINTERVAL(1 + MOD(x.lvl, 10), 'DAY') END
FROM (
    SELECT n.lvl,
           u.app_users_id,
           p.properties_id,
           p.price,
           r.rates_id,
           r.interest_rate,
           120 + 60 * MOD(n.lvl, 3) AS tenor,
           DECODE(MOD(n.lvl, 6), 0, 'SUBMITTED', 1, 'DOCUMENT_VERIFICATION',
                                 2, 'CREDIT_SCORING', 3, 'UNDER_REVIEW',
                                 4, 'APPROVED', 'REJECTED') AS status,
           TIMESTAMP '2025-01-01 08:00:00'
               + NUMTODSINTERVAL(MOD(n.lvl * 37, 455), 'DAY') AS submitted_at
    FROM   (SELECT LEVEL AS lvl FROM dual CONNECT BY LEVEL <= 50000) n
    JOIN   gry_app_users u
           ON u.email = 'uji' || LPAD(MOD(n.lvl, 500) + 1, 4, '0') || '@example.com'
    JOIN   gry_properties p
           ON p.name = 'UJI Properti ' || LPAD(MOD(n.lvl, 20) + 1, 2, '0')
    JOIN   gry_rates r
           ON r.rate_name = 'UJI Rate'
) x;

COMMIT;


-- =============================================================================
-- 3. Statistik, supaya optimizer tahu ukuran dan sebaran data terbaru
-- =============================================================================
BEGIN
    DBMS_STATS.GATHER_TABLE_STATS(USER, 'GRY_APPLICATIONS', cascade => TRUE);
    DBMS_STATS.GATHER_TABLE_STATS(USER, 'GRY_APP_USERS', cascade => TRUE);
END;
/
