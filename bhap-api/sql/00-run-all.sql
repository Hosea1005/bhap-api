-- 00 Bangun ulang database group dari nol
-- Buka file ini di VS Code, pasang koneksi ALP_DEV @ FREEPDB1, tekan F5 (Run Script).
-- Harus aman dijalankan berkali-kali: 01-ddl.sql menghapus objek lama dulu.
-- 03-test-invalid.sql dan 06-transaksi.sql tidak dipanggil di sini (sengaja memicu error); jalankan terpisah.
-- Urutan tidak boleh ditukar: 05 membuat view di atas tabel hasil 01, dan 07
-- mengukur plan di atas data hasil 04.

@@01-ddl.sql
-- 08-identitas-user.sql tidak lagi dipakai untuk database baru: identitas
-- pemohon disimpan di gry_applicant_identities (09). 08 hanya relevan untuk
-- database lama yang datanya dipindah oleh 09.
@@09-identitas-pemohon.sql
-- Outbox event untuk notification-service (RabbitMQ).
@@11-outbox.sql
-- Skema API Handoff (cabang, parameter, audit, notifikasi in-app, dst.).
@@12-handoff.sql
-- Kolom gry_app_users milik service auth (consent, cabang, last login, undangan).
@@../../auth/sql/01-users-handoff.sql
@@02-seed.sql
-- Data SIM untuk kolom/tabel handoff (rekening koran, atribut properti, dst.).
@@13-seed-handoff.sql
@@14-devices.sql
-- Informasi properti (cluster, listrik, sertifikat, dst.) dan fasilitas (F2).
@@15-property-detail.sql
-- Permintaan FE: kuota unit, koordinat, konfirmasi sebelum pengajuan, perbaikan seed.
@@16-fe-requests.sql
-- Deskripsi dan logo developer, lalu katalog asli dari sumber publik.
@@17-developer-profile.sql
@@18-seed-katalog-publik.sql
@@04-test-data.sql
-- Tanggal berlaku produk bunga tanpa jam (temuan ADM-025).
@@19-rate-effective-date.sql
@@05-laporan.sql
-- Role Pemutus Kredit dan Administrasi Kredit; menggantikan view 05, jadi
-- harus sesudahnya.
@@20-role-pemutus-adk.sql
-- Aturan 5 gry_cek_validasi: penolakan sebelum skor bukan pelanggaran.
@@21-cek-validasi-tolak-awal.sql
@@07-index.sql

-- Ringkasan jumlah baris tiap tabel (SIM + UJI).
-- Harapan sesudah 01 -> 02 -> 13 -> 18 -> 04 -> 20: 512, 9, 7, 34, 8, 10, 50006, 23, 3, 21, 3.
-- Rinciannya: data SIM (10 + 2 akun demo dari 20, 4, 6, 7, 8, 10, 6, 23, 3, 21, 3) ditambah data UJI
-- dari 04-test-data.sql (500 akun, 1 developer, 1 produk bunga, 20 properti,
-- 50.000 pengajuan) dan katalog publik dari 18 (4 developer, 7 properti). Angka berbeda berarti ada file yang gagal di tengah jalan.
SELECT 'GRY_APP_USERS' AS tabel, COUNT(*) AS jumlah FROM gry_app_users
UNION ALL SELECT 'GRY_DEVELOPERS', COUNT(*) FROM gry_developers
UNION ALL SELECT 'GRY_RATES', COUNT(*) FROM gry_rates
UNION ALL SELECT 'GRY_PROPERTIES', COUNT(*) FROM gry_properties
UNION ALL SELECT 'GRY_PROPERTY_IMAGES', COUNT(*) FROM gry_property_images
UNION ALL SELECT 'GRY_SIMULATIONS', COUNT(*) FROM gry_simulations
UNION ALL SELECT 'GRY_APPLICATIONS', COUNT(*) FROM gry_applications
UNION ALL SELECT 'GRY_DOCUMENTS', COUNT(*) FROM gry_documents
UNION ALL SELECT 'GRY_SCORES', COUNT(*) FROM gry_scores
UNION ALL SELECT 'GRY_STATUS_HISTORY', COUNT(*) FROM gry_status_history
UNION ALL SELECT 'GRY_APPROVALS', COUNT(*) FROM gry_approvals;
