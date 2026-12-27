-- 20 Role Pemutus Kredit (APPROVER) dan Administrasi Kredit (CREDIT_ADMIN).
--
-- Acuan: dokumen 33 (spesifikasi) dan 35 (kebutuhan backend) fase F2.
--
-- Isi:
--   1. Role dan status baru di CHECK constraint, aturan decided_at untuk akad.
--   2. Kolom baru: gry_applications.approver_revision_count,
--      gry_approvals.actor_role; gry_status_history.actor_role diperlebar.
--   3. Tabel baru: gry_akad_schedules (jadwal akad, satu ACTIVE per pengajuan)
--      dan gry_credit_letters (arsip PDF SPK per versi).
--   4. View gry_lap_ringkasan dan gry_cek_validasi mengikuti alur baru.
--   5. Akun demo approver1@example.com dan adk1@example.com (cabang 1).
--
-- Aman dijalankan berkali-kali, juga di database berisi data (pola
-- gry_ddl_once dari 12-handoff.sql). Hanya menambah, jadi bhap-api versi lama
-- tetap jalan sesudahnya.
--
-- Urutan di 00-run-all.sql: sesudah 05-laporan.sql (view di bagian 4
-- menggantikan versi 05). Kalau 05 dijalankan ulang, jalankan 20 sesudahnya.
-- Jangan jalankan ulang 12-handoff.sql setelah ada data berstatus baru: daftar
-- status di sana masih yang lama dan ADD CONSTRAINT-nya akan gagal.

-- Dibuat juga di 12-handoff.sql; diulang di sini supaya skrip ini bisa
-- dijalankan sendiri.
CREATE OR REPLACE PROCEDURE gry_ddl_once (p_sql IN VARCHAR2) AUTHID CURRENT_USER AS
BEGIN
    EXECUTE IMMEDIATE p_sql;
EXCEPTION
    WHEN OTHERS THEN
        IF SQLCODE IN (-955, -1430, -2260, -2261, -2264, -2275, -1408, -2443, -1442, -1451) THEN
            NULL;
        ELSE
            RAISE;
        END IF;
END;
/


-- =============================================================================
-- 1. Role, status, dan aturan decided_at
-- =============================================================================
BEGIN
    gry_ddl_once('ALTER TABLE gry_app_users DROP CONSTRAINT ck_gry_app_users_role');
    gry_ddl_once(q'[ALTER TABLE gry_app_users ADD CONSTRAINT ck_gry_app_users_role CHECK (role IN
        ('ADMIN', 'STAFF', 'APPROVER', 'CREDIT_ADMIN', 'NASABAH'))]');

    gry_ddl_once('ALTER TABLE gry_applications DROP CONSTRAINT ck_gry_applications_status');
    gry_ddl_once(q'[ALTER TABLE gry_applications ADD CONSTRAINT ck_gry_applications_status CHECK (status IN
        ('SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'CREDIT_SCORING',
         'UNDER_REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED',
         'REJECTED'))]');

    -- decided_at = waktu keputusan akhir (pemutus, atau analis untuk tolak dan
    -- data alur lama). Tetap terisi selama akad dijadwalkan dan sesudah selesai.
    gry_ddl_once('ALTER TABLE gry_applications DROP CONSTRAINT ck_gry_applications_decided');
    gry_ddl_once(q'[ALTER TABLE gry_applications ADD CONSTRAINT ck_gry_applications_decided CHECK (
        (status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED') AND decided_at IS NOT NULL) OR
        (status NOT IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED') AND decided_at IS NULL))]');

    gry_ddl_once('ALTER TABLE gry_status_history DROP CONSTRAINT ck_gry_status_history_to');
    gry_ddl_once(q'[ALTER TABLE gry_status_history ADD CONSTRAINT ck_gry_status_history_to CHECK (to_status IN
        ('SUBMITTED', 'DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION', 'CREDIT_SCORING',
         'UNDER_REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED',
         'REJECTED'))]');
END;
/


-- =============================================================================
-- 2. Kolom baru dan kolom yang diperlebar
-- =============================================================================
BEGIN
    -- Berapa kali pemutus mengembalikan pengajuan ke analis (N2).
    gry_ddl_once('ALTER TABLE gry_applications ADD (approver_revision_count NUMBER(4) DEFAULT 0 NOT NULL)');
    gry_ddl_once(q'[ALTER TABLE gry_applications ADD CONSTRAINT ck_gry_applications_apr_rev CHECK
        (approver_revision_count >= 0)]');

    -- CREDIT_ADMIN 12 karakter, kolom lama hanya 10. Memperlebar ke ukuran yang
    -- sama tidak memicu error, jadi aman diulang.
    EXECUTE IMMEDIATE 'ALTER TABLE gry_status_history MODIFY (actor_role VARCHAR2(20))';
    gry_ddl_once('ALTER TABLE gry_status_history DROP CONSTRAINT ck_gry_status_history_actor');
    gry_ddl_once(q'[ALTER TABLE gry_status_history ADD CONSTRAINT ck_gry_status_history_actor CHECK
        (actor_role IS NULL OR actor_role IN ('NASABAH', 'STAFF', 'APPROVER', 'CREDIT_ADMIN', 'ADMIN', 'SYSTEM'))]');
    gry_ddl_once('ALTER TABLE gry_status_history DROP CONSTRAINT ck_gry_status_history_event');
    gry_ddl_once(q'[ALTER TABLE gry_status_history ADD CONSTRAINT ck_gry_status_history_event CHECK
        (event IS NULL OR event IN ('DOCUMENT_UPLOADED', 'DOCUMENT_VERIFIED', 'DOCUMENT_REJECTED',
                                    'AKAD_RESCHEDULED'))]');

    -- Siapa yang mengambil aksi: analis (rekomendasi) atau pemutus (keputusan).
    -- Baris lama otomatis STAFF lewat DEFAULT.
    gry_ddl_once(q'[ALTER TABLE gry_approvals ADD (actor_role VARCHAR2(20) DEFAULT 'STAFF' NOT NULL)]');
    gry_ddl_once(q'[ALTER TABLE gry_approvals ADD CONSTRAINT ck_gry_approvals_actor CHECK
        (actor_role IN ('STAFF', 'APPROVER'))]');
    gry_ddl_once('CREATE INDEX ix_gry_approvals_app_role ON gry_approvals (applications_id, actor_role, created_at)');

    gry_ddl_once('ALTER TABLE gry_inbox_notifications DROP CONSTRAINT ck_gry_inbox_notif_type');
    gry_ddl_once(q'[ALTER TABLE gry_inbox_notifications ADD CONSTRAINT ck_gry_inbox_notif_type CHECK (type IN
        ('APPLICATION_SUBMITTED', 'DOCUMENT_VERIFICATION', 'REVISION_REQUESTED',
         'CREDIT_SCORING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED',
         'AKAD_SCHEDULED', 'AKAD_RESCHEDULED', 'COMPLETED'))]');
END;
/


-- =============================================================================
-- 3. Tabel baru
-- =============================================================================
BEGIN
    -- Satu baris per jadwal. Ubah jadwal = baris lama RESCHEDULED, baris baru
    -- ACTIVE; akad selesai = DONE. INACTIVE disediakan untuk koreksi manual.
    gry_ddl_once(q'[
        CREATE TABLE gry_akad_schedules (
            akad_schedules_id   NUMBER GENERATED BY DEFAULT ON NULL AS IDENTITY,
            applications_id     NUMBER          NOT NULL,
            scheduled_at        TIMESTAMP       NOT NULL,
            branches_id         NUMBER          NOT NULL,
            notary_name         VARCHAR2(150)   NOT NULL,
            notes               VARCHAR2(1000)  NOT NULL,
            status              VARCHAR2(20)    DEFAULT 'ACTIVE' NOT NULL,
            reason              VARCHAR2(500),
            created_by          NUMBER          NOT NULL,
            created_at          TIMESTAMP       DEFAULT SYSTIMESTAMP NOT NULL,
            updated_at          TIMESTAMP,
            CONSTRAINT pk_gry_akad_schedules PRIMARY KEY (akad_schedules_id),
            CONSTRAINT fk_gry_akad_schedules_app FOREIGN KEY (applications_id)
                REFERENCES gry_applications (applications_id),
            CONSTRAINT fk_gry_akad_schedules_branch FOREIGN KEY (branches_id)
                REFERENCES gry_branches (branches_id),
            CONSTRAINT fk_gry_akad_schedules_user FOREIGN KEY (created_by)
                REFERENCES gry_app_users (app_users_id),
            CONSTRAINT ck_gry_akad_schedules_status CHECK
                (status IN ('ACTIVE', 'RESCHEDULED', 'DONE', 'INACTIVE'))
        )]');
    -- Paling banyak satu jadwal ACTIVE per pengajuan. Baris non-ACTIVE bernilai
    -- NULL di ekspresi ini, dan NULL tidak ikut dicek unik.
    gry_ddl_once(q'[CREATE UNIQUE INDEX uq_gry_akad_schedules_active ON gry_akad_schedules
        (CASE WHEN status = 'ACTIVE' THEN applications_id END)]');
    gry_ddl_once('CREATE INDEX ix_gry_akad_schedules_app ON gry_akad_schedules (applications_id, created_at)');
    gry_ddl_once('CREATE INDEX ix_gry_akad_schedules_branch ON gry_akad_schedules (branches_id)');
    gry_ddl_once('CREATE INDEX ix_gry_akad_schedules_user ON gry_akad_schedules (created_by)');

    -- Arsip PDF SPK. Nomor surat tetap per pengajuan, versi naik setiap jadwal
    -- berubah. Versi lama tidak dihapus.
    gry_ddl_once(q'[
        CREATE TABLE gry_credit_letters (
            credit_letters_id   NUMBER GENERATED BY DEFAULT ON NULL AS IDENTITY,
            applications_id     NUMBER          NOT NULL,
            letter_number       VARCHAR2(30)    NOT NULL,
            version             NUMBER(4)       NOT NULL,
            storage_path        VARCHAR2(500)   NOT NULL,
            akad_schedules_id   NUMBER          NOT NULL,
            generated_by        NUMBER          NOT NULL,
            generated_at        TIMESTAMP       DEFAULT SYSTIMESTAMP NOT NULL,
            CONSTRAINT pk_gry_credit_letters PRIMARY KEY (credit_letters_id),
            CONSTRAINT uq_gry_credit_letters_ver UNIQUE (letter_number, version),
            CONSTRAINT fk_gry_credit_letters_app FOREIGN KEY (applications_id)
                REFERENCES gry_applications (applications_id),
            CONSTRAINT fk_gry_credit_letters_akad FOREIGN KEY (akad_schedules_id)
                REFERENCES gry_akad_schedules (akad_schedules_id),
            CONSTRAINT fk_gry_credit_letters_user FOREIGN KEY (generated_by)
                REFERENCES gry_app_users (app_users_id),
            CONSTRAINT ck_gry_credit_letters_ver CHECK (version >= 1)
        )]');
    gry_ddl_once('CREATE INDEX ix_gry_credit_letters_app ON gry_credit_letters (applications_id, version)');
    gry_ddl_once('CREATE INDEX ix_gry_credit_letters_akad ON gry_credit_letters (akad_schedules_id)');
    gry_ddl_once('CREATE INDEX ix_gry_credit_letters_user ON gry_credit_letters (generated_by)');
END;
/

COMMENT ON TABLE gry_akad_schedules IS 'Jadwal akad kredit per pengajuan. Satu baris per jadwal; hanya satu yang ACTIVE, jadwal lama tersimpan sebagai RESCHEDULED.';
COMMENT ON TABLE gry_credit_letters IS 'Arsip PDF Surat Persetujuan Kredit (SPK). Nomor tetap per pengajuan, versi naik setiap jadwal akad berubah.';
COMMENT ON COLUMN gry_applications.approver_revision_count IS 'Berapa kali pemutus mengembalikan pengajuan ke analis.';
COMMENT ON COLUMN gry_approvals.actor_role IS 'STAFF = rekomendasi/keputusan analis, APPROVER = keputusan pemutus.';


-- =============================================================================
-- 4. View laporan mengikuti alur baru (menggantikan versi 05-laporan.sql)
--    "Sudah disetujui" = APPROVED, AKAD_SCHEDULED, COMPLETED.
-- =============================================================================
CREATE OR REPLACE VIEW gry_lap_ringkasan AS
SELECT p.city                                                           AS kota,
       COUNT(*)                                                         AS jumlah_pengajuan,
       COUNT(CASE WHEN a.status = 'SUBMITTED' THEN 1 END)               AS submitted,
       COUNT(CASE WHEN a.status = 'DOCUMENT_VERIFICATION' THEN 1 END)   AS verifikasi_dokumen,
       COUNT(CASE WHEN a.status = 'DOCUMENT_REVISION' THEN 1 END)       AS perlu_perbaikan,
       COUNT(CASE WHEN a.status = 'CREDIT_SCORING' THEN 1 END)          AS credit_scoring,
       COUNT(CASE WHEN a.status = 'UNDER_REVIEW' THEN 1 END)            AS under_review,
       COUNT(CASE WHEN a.status = 'PENDING_APPROVAL' THEN 1 END)        AS menunggu_pemutus,
       -- approved mencakup akad_dijadwalkan dan akad_selesai
       COUNT(CASE WHEN a.status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED') THEN 1 END)
                                                                        AS approved,
       COUNT(CASE WHEN a.status = 'AKAD_SCHEDULED' THEN 1 END)          AS akad_dijadwalkan,
       COUNT(CASE WHEN a.status = 'COMPLETED' THEN 1 END)               AS akad_selesai,
       COUNT(CASE WHEN a.status = 'REJECTED' THEN 1 END)                AS rejected,
       -- persen disetujui dari pengajuan yang SUDAH diputuskan; NULL bila belum ada
       ROUND(100 * COUNT(CASE WHEN a.status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED') THEN 1 END)
             / NULLIF(COUNT(CASE WHEN a.status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED')
                                 THEN 1 END), 0), 1)
                                                                        AS persen_disetujui,
       ROUND(AVG(CAST(a.decided_at AS DATE) - CAST(a.submitted_at AS DATE)), 1)
                                                                        AS rata_hari_proses,
       SUM(CASE WHEN a.status IN ('APPROVED', 'AKAD_SCHEDULED', 'COMPLETED') THEN a.loan_amount ELSE 0 END)
                                                                        AS pinjaman_disetujui
FROM   gry_applications a
JOIN   gry_properties p ON p.properties_id = a.properties_id
WHERE  a.application_number NOT LIKE 'UJI-%'
GROUP  BY p.city;


CREATE OR REPLACE VIEW gry_cek_validasi AS
-- 1. Pinjaman = harga x (1 - DP)
SELECT 'pinjaman tidak sesuai harga dan DP' AS aturan, a.application_number AS data
FROM   gry_applications a
WHERE  ABS(a.loan_amount - a.property_price_snapshot * (1 - a.dp_percentage / 100)) > 1
UNION ALL
-- 2. Cicilan = rumus anuitas (toleransi Rp1 untuk pembulatan)
SELECT 'cicilan tidak sesuai rumus anuitas', a.application_number
FROM   gry_applications a
WHERE  ABS(a.monthly_installment
           - a.loan_amount * (a.interest_rate_snapshot / 1200)
             / (1 - POWER(1 + a.interest_rate_snapshot / 1200, -a.tenor_months))) > 1
UNION ALL
-- 3. Tenor berada dalam rentang produk bunga yang dipilih
SELECT 'tenor di luar rentang produk bunga', a.application_number
FROM   gry_applications a
JOIN   gry_rates r ON r.rates_id = a.rates_id
WHERE  a.tenor_months NOT BETWEEN r.min_tenor_months AND r.max_tenor_months
UNION ALL
-- 4. Lolos verifikasi hanya bila keempat dokumen wajib versi terbaru VERIFIED
SELECT 'dokumen wajib belum lengkap terverifikasi', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('CREDIT_SCORING', 'UNDER_REVIEW', 'PENDING_APPROVAL',
                    'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    (SELECT COUNT(DISTINCT d.doc_type)
        FROM   gry_documents d
        WHERE  d.applications_id = a.applications_id
        AND    d.doc_type IN ('KTP', 'NPWP', 'SLIP_GAJI', 'REKENING_KORAN')
        AND    d.is_latest = 1
        AND    d.verification_status = 'VERIFIED') < 4
UNION ALL
-- 5. Sesudah tahap scoring, skor harus ada
SELECT 'belum punya skor kredit', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('UNDER_REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED',
                    'COMPLETED', 'REJECTED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    NOT EXISTS (SELECT 1 FROM gry_scores s WHERE s.applications_id = a.applications_id)
UNION ALL
-- 6. Keputusan harus didukung catatan keputusan yang sesuai. Disetujui: APPROVE
--    dari pemutus, atau APPROVE dari analis untuk data alur lama. Menunggu
--    pemutus: ada rekomendasi APPROVE dari analis.
SELECT 'keputusan tidak tercatat', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('PENDING_APPROVAL', 'APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED')
AND    a.application_number NOT LIKE 'UJI-%'
AND    NOT EXISTS (SELECT 1 FROM gry_approvals v
                   WHERE  v.applications_id = a.applications_id
                   AND    v.action = DECODE(a.status, 'REJECTED', 'REJECT', 'APPROVE')
                   AND    (a.status <> 'PENDING_APPROVAL' OR v.actor_role = 'STAFF'))
UNION ALL
-- 7. Riwayat status terakhir sama dengan status pengajuan
SELECT 'riwayat status tidak sinkron', a.application_number
FROM   gry_applications a
WHERE  a.application_number NOT LIKE 'UJI-%'
AND    NVL((SELECT MAX(h.to_status) KEEP (DENSE_RANK LAST ORDER BY h.changed_at, h.status_history_id)
            FROM   gry_status_history h
            WHERE  h.applications_id = a.applications_id), '-') <> a.status
UNION ALL
-- 8. Pemohon harus ber-role NASABAH
SELECT 'pemohon bukan nasabah', a.application_number
FROM   gry_applications a
JOIN   gry_app_users u ON u.app_users_id = a.app_users_id
WHERE  u.role <> 'NASABAH'
UNION ALL
-- 9. Verifikator dokumen harus STAFF; pemberi keputusan harus ber-role sesuai
--    actor_role barisnya (email terenkripsi, jadi yang ditampilkan id user).
SELECT 'verifikator atau pemutus tidak sesuai role', 'app_users_id ' || u.app_users_id
FROM   gry_app_users u
WHERE  (u.role <> 'STAFF'
        AND EXISTS (SELECT 1 FROM gry_documents d WHERE d.verified_by = u.app_users_id))
OR     EXISTS (SELECT 1 FROM gry_approvals v
               WHERE  v.reviewer_id = u.app_users_id
               AND    v.actor_role <> u.role)
UNION ALL
-- 10. Analis pemberi rekomendasi dan pemutus yang menyetujui orang yang sama
--     (seharusnya dicegah SAME_REVIEWER). Dibandingkan dengan rekomendasi
--     analis terakhir sebelum keputusan pemutus.
SELECT 'analis dan pemutus orang yang sama', a.application_number
FROM   gry_applications a
JOIN   gry_approvals v ON v.applications_id = a.applications_id
WHERE  v.actor_role = 'APPROVER'
AND    a.application_number NOT LIKE 'UJI-%'
AND    v.reviewer_id = (SELECT MAX(s.reviewer_id) KEEP (DENSE_RANK LAST ORDER BY s.created_at, s.approvals_id)
                        FROM   gry_approvals s
                        WHERE  s.applications_id = v.applications_id
                        AND    s.actor_role = 'STAFF'
                        AND    s.action = 'APPROVE'
                        AND    s.created_at <= v.created_at)
UNION ALL
-- 11. Akad dijadwalkan harus punya tepat satu jadwal ACTIVE; akad selesai harus
--     punya jadwal DONE. Keduanya harus punya SPK.
SELECT 'jadwal akad atau SPK tidak sesuai status', a.application_number
FROM   gry_applications a
WHERE  a.status IN ('AKAD_SCHEDULED', 'COMPLETED')
AND    (NOT EXISTS (SELECT 1 FROM gry_akad_schedules k
                    WHERE  k.applications_id = a.applications_id
                    AND    k.status = DECODE(a.status, 'AKAD_SCHEDULED', 'ACTIVE', 'DONE'))
        OR NOT EXISTS (SELECT 1 FROM gry_credit_letters c WHERE c.applications_id = a.applications_id))
UNION ALL
-- 12. Jadwal ACTIVE hanya boleh ada saat pengajuan AKAD_SCHEDULED
SELECT 'jadwal akad aktif di luar status akad', a.application_number
FROM   gry_applications a
JOIN   gry_akad_schedules k ON k.applications_id = a.applications_id
WHERE  k.status = 'ACTIVE'
AND    a.status <> 'AKAD_SCHEDULED';


-- =============================================================================
-- 5. Akun demo role baru (cabang 1, KC Bekasi)
--
-- Email dan nama ditulis plaintext; service auth mengenkripsinya saat start
-- (PiiBackfill). Karena sesudah itu email tidak bisa dicari dengan "=", akun
-- hanya dibuat bila belum ada pengguna dengan role tersebut sama sekali.
-- Password diisi lewat scripts/hash-password.js --all (sama dengan akun seed).
-- =============================================================================
INSERT INTO gry_app_users (name, email, password_hash, role, phone, branches_id)
SELECT 'SIM Ratna Kusuma', 'approver1@example.com', 'HASH-SIMULASI-BUKAN-PASSWORD', 'APPROVER',
       '02150000004', (SELECT MIN(branches_id) FROM gry_branches WHERE branches_id = 1)
FROM   dual
WHERE  NOT EXISTS (SELECT 1 FROM gry_app_users WHERE role = 'APPROVER' OR email = 'approver1@example.com');

INSERT INTO gry_app_users (name, email, password_hash, role, phone, branches_id)
SELECT 'SIM Sinta Maharani', 'adk1@example.com', 'HASH-SIMULASI-BUKAN-PASSWORD', 'CREDIT_ADMIN',
       '02150000005', (SELECT MIN(branches_id) FROM gry_branches WHERE branches_id = 1)
FROM   dual
WHERE  NOT EXISTS (SELECT 1 FROM gry_app_users WHERE role = 'CREDIT_ADMIN' OR email = 'adk1@example.com');

COMMIT;


-- =============================================================================
-- Periksa hasilnya
-- =============================================================================
SELECT role, COUNT(*) AS jumlah FROM gry_app_users GROUP BY role ORDER BY role;
SELECT * FROM gry_lap_ringkasan ORDER BY kota;
SELECT COUNT(*) AS baris_bermasalah FROM gry_cek_validasi;
