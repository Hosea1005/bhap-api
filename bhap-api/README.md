# BHAP API

API platform KPR BHAP by BNI. Express + Oracle Database Free 23ai + JWT, dengan
arsitektur berlapis: routes → controllers → services → repositories.

## Menjalankan

```bash
npm install
cp .env.example .env        # lalu isi DB_PASSWORD, ORACLE_PWD
npm run db:up               # Oracle container; pertama kali butuh ~5 menit
# jalankan sql/00-run-all.sql lewat SQL Developer atau VS Code
npm run dev
```

Login, register, refresh, dan logout **tidak ada di service ini**: semuanya di
service auth (Java, `../auth`). Service ini hanya memverifikasi access token
RS256 yang diterbitkannya memakai public key (`JWT_PUBLIC_KEY_PATH`, default
`../auth/src/main/resources/keys/public.pem`).

Klien memanggil keduanya lewat **API Gateway** di `http://localhost:8080/api/v1`
(lihat `../gateway/README.md`).

Cek API hidup: `curl http://localhost:3000/api/v1/health` (langsung) atau
`curl http://localhost:8080/api/v1/health` (lewat gateway)

Test aturan bisnis berjalan tanpa database dan tanpa npm install:

```bash
node --test test/unit/domain.test.js
```

## Mencoba endpoint

Swagger UI ada di `http://localhost:3000/api/v1/docs/` (JSON mentahnya di
`/docs/openapi.json`), tidak dipasang saat `NODE_ENV=production`. Dokumennya
disusun dari router dan skema zod yang sedang berjalan. Saat menambah route,
tambahkan ringkasannya di `src/docs/operations.js`; kalau lupa,
test gagal. Bentuk isi response belum dirinci di sana.

| Berkas | Untuk |
| --- | --- |
| `docs/curl.md` | 50 perintah curl, siap tempel di Git Bash atau WSL |
| `docs/api.http` | 50 permintaan untuk ekstensi REST Client di VS Code |
| `scripts/hash-password.js` | Memasang password yang benar-benar bisa dipakai login |

Di Windows, `docs/api.http` jauh lebih nyaman: `curl` di PowerShell sebenarnya
alias untuk `Invoke-WebRequest`, dan JSON di cmd harus di-escape. REST Client
tidak punya masalah itu, dan token hasil login otomatis dipakai permintaan
berikutnya.

**Akun seed tidak bisa login sebelum ini dijalankan.** Seluruh akun di
`02-seed.sql` memakai `HASH-SIMULASI-BUKAN-PASSWORD`, yang bukan hash bcrypt:

```bash
node scripts/hash-password.js rahasia123 --all
```

Perintah itu mencetak satu `UPDATE` untuk dijalankan di SQL Developer. Setelah
itu kesepuluh akun seed bisa login dengan `rahasia123`, termasuk
`admin@example.com` dan kedua akun STAFF.

## Arsitektur berlapis

```
HTTP request
    │
    ▼
routes/         alamat URL + middleware (login, peran, validasi)
    │
    ▼
controllers/    membaca request, memanggil service, menyusun response
    │
    ▼
services/       aturan dan alur bisnis, transaksi
    │
    ▼
repositories/   SQL
    │
    ▼
database/       koneksi Oracle
```

Contoh untuk detail pengajuan:

| Lapisan | Berkas | Yang dipanggil |
| --- | --- | --- |
| route | `routes/application.routes.js` | `application.detail` |
| controller | `controllers/applicationController.js` | `applicationService.getApplicationDetail(...)` |
| service | `services/applicationService.js` | `this.applications.findDetailById(id)` |
| repository | `repositories/applicationRepository.js` | `SELECT ... FROM gry_applications` |

Login, register, profil, password, dan administrasi akun (`/auth/**` dan
`/users/**`) **tidak** ada di sini: semuanya di service auth (Java), dan API
Gateway mengarahkan path itu ke sana. bhap-api hanya **membaca**
`gry_app_users` (cek token dan nama pemohon); data KTP/NPWP pemohon disimpan
di tabel miliknya sendiri, `gry_applicant_identities`.

### Struktur folder

```
src/
├── server.js            titik masuk: database (Sequelize) dulu, baru listen
├── app.js               perakitan Express
├── container.js         merakit repository, integrasi, dan service
├── routes/              satu *.routes.js per fitur, dirakit di index.js
├── controllers/         satu per fitur
├── services/            satu per fitur; shared/ untuk helper lintas service
├── repositories/        satu per tabel/area, query lewat model Sequelize
├── database/            Sequelize + models/ (satu per tabel), mapper, sql.js,
│                        unit of work, terjemahan error ORA
├── models/              User, Application
├── rules/               perhitungan murni: anuitas, skor, status, pencocokan
├── integrations/        layanan luar: AI, e-KYC, biro kredit, storage, JWT/bcrypt
├── middlewares/         auth, upload, validasi, error handler
├── validators/          skema zod, satu *.schemas.js per fitur
├── presenters/          bentuk response
├── docs/                Swagger / OpenAPI
├── errors/              hierarki error yang membawa `code`
├── utils/               helper kecil
├── config/              env.js (satu-satunya pembaca process.env), http.js
└── constants.js         nilai yang juga dijaga CHECK di 01-ddl.sql
test/
├── architecture.test.js alur antar lapisan
├── unit/                aturan bisnis dan service dengan repository tiruan
└── http/                unggahan, penyajian foto, dan dokumentasi lewat Express
```

### Aturan antar lapisan

| Lapisan | Boleh `import` | Tidak boleh |
| --- | --- | --- |
| `routes/` | controllers, middlewares, validators | service, repository |
| `controllers/` | presenters | repository, database, SQL |
| `services/` | rules, models | Express, SQL, paket npm |
| `repositories/` | database, models | service, Express |

Service tidak meng-`import` repository: ia menerimanya lewat constructor, dan
`container.js` yang memasangkannya. Karena itu service bisa diuji dengan objek
tiruan tanpa database menyala. `test/architecture.test.js` gagal kalau ada
`import` yang melawan alur ini; daftar lengkapnya ada di berkas tersebut.

### Menambah fitur

1. SQL di `repositories/`.
2. Alur bisnis sebagai method di `services/`; perhitungan murni di `rules/`.
3. Method di `controllers/` yang memanggil service tersebut.
4. Skema di `validators/`, route di `routes/`, ringkasan di `docs/operations.js`.
5. Service atau dependensi baru disambungkan di `container.js`.

### ES Modules

Project memakai `import` / `export` (`"type": "module"`), bukan `require`.

- **Ekstensi wajib ditulis**: `'../errors/index.js'`, bukan `'../errors'`. Salah
  ketik langsung gagal saat start, dan `test/architecture.test.js` memeriksanya.
- Satu kelas per berkas diekspor sebagai `export default`; berkas yang berisi
  beberapa fungsi memakai `export { ... }`.

## Navigasi di VS Code

`jsconfig.json` dan anotasi JSDoc membuat Ctrl+Click bekerja dari route sampai
SQL: `application.detail` → `applicationService.getApplicationDetail` →
`this.applications.findDetailById`.

| Tombol | Hasil |
| --- | --- |
| `F12` atau Ctrl+Click | Lompat ke definisi |
| `Alt+F12` | Intip definisi tanpa pindah berkas |
| `Shift+F12` | Semua tempat yang memanggilnya |
| `Ctrl+T` | Cari nama kelas atau fungsi di seluruh proyek |
| `Ctrl+Shift+O` | Daftar isi berkas yang sedang dibuka |

Kalau membuat controller atau service baru, salin pola komentar `@param` di
atas fungsi atau constructor-nya. Tanpa itu editor tidak tahu tipe parameternya.

Jalankan `npm install` lebih dulu. `@types/*` di devDependencies yang membuat
hover pada `req`, `res`, dan `oracledb` berisi keterangan.

## Akses database: Sequelize

Repository memakai model Sequelize (`src/database/models/`, satu file per
tabel, digenerate dari skema database live). Model hanya memetakan tabel yang
sudah ada: skema tetap dikelola skrip `sql/`, `sequelize.sync()` tidak pernah
dipakai, dan relasi didefinisikan dengan `constraints: false`.

- **Nama tabel/kolom ditulis HURUF BESAR** di model (`GRY_BRANCHES`,
  `NAME`). Sequelize mengutip nama, dan Oracle membedakan huruf di nama
  berkutip; huruf kecil berarti ORA-00942/ORA-00904.
- **Kolom desimal memakai `DataTypes.DOUBLE`**, bukan `DECIMAL`: `DECIMAL`
  dikembalikan dialect oracle sebagai teks (`'5.75'`).
- **Transaksi**: `UnitOfWork.run(work)` membuka transaksi Sequelize dan
  memberi `tx`; repository meneruskannya lewat `BaseRepository.options(tx)`.
- **Jangan kirim objek `Date` sebagai nilai kolom.** Driver menulisnya dengan
  zona lokal proses. Pakai `now()` (SYSTIMESTAMP), `toDate('YYYY-MM-DD')`,
  atau `toTimestampUtc()` dari `database/sql.js`.
- **Pencarian teks** memakai `containsText()` (INSTR + UPPER), bukan `LIKE`,
  supaya `%` dan `_` dari klien dicari sebagai huruf.
- **SQL mentah** hanya di dua tempat: agregat dashboard
  (`BaseRepository.read` -> `sequelize.query`) dan `outboxRepository.lockPending`
  (`FOR UPDATE SKIP LOCKED` dengan `maxRows`, lewat koneksi transaksi).

## Hal yang mudah salah, dan sudah ditangani

**Kolom CLOB tidak kembali sebagai string.** Ada dua di schema ini:
`gry_properties.description` dan `gry_scores.breakdown_json`. Tanpa
`oracledb.fetchAsString = [oracledb.CLOB]`, keduanya kembali sebagai objek Lob
dan JSON response berisi `{}` tanpa satu pun pesan error. Dipasang sekali di
`database/connection.js`, pada modul oracledb yang juga dipakai Sequelize.

**Nama kolom.** Model memetakan kolom HURUF BESAR ke atribut camelCase
(`APPLICATION_NUMBER` -> `applicationNumber`); untuk SQL mentah, `toCamel()` di
`mapper.js` yang menerjemahkannya.

**Zona waktu sesi.** Pool Sequelize tidak memakai `sessionCallback`
node-oracledb, jadi `ALTER SESSION SET TIME_ZONE = '+00:00'` dipasang lewat
hook `afterConnect` di `database/connection.js`. Tanpa itu perbandingan dengan
SYSTIMESTAMP bergeser 7 jam.

**Pembagi bunga 1200, bukan 12.** `interestRate` disimpan sebagai persen
(`7.25`), bukan desimal. Salah pembagi menghasilkan angka yang tetap masuk akal,
hanya seratus kali lipat. Ada test yang mengunci ini.

**Berkas dokumen tidak disajikan sebagai file statis.** Isinya KTP dan slip
gaji. Folder `storage/` berada di luar apa pun yang disajikan web server, dan
satu-satunya jalan keluar adalah
`GET /applications/:id/documents/:docId/file` yang memeriksa token dan
kepemilikan lebih dulu. Jangan pernah menambahkan `express.static` untuk folder
itu.

**Keputusan ganda.** `transitionStatus` memakai `UPDATE ... AND status =
:expectedFrom` lalu memeriksa jumlah baris terpengaruh. Nol berarti ada staf
lain yang mendahului, dan seluruh transaksi dibatalkan -- bukan dilanjutkan ke
INSERT berikutnya. Polanya mengikuti `sql/06-transaksi.sql` Skenario A.

**Satu batas DSR.** Dipakai bersama oleh cek kemampuan dan credit scoring, dari
`DSR_LIMIT_PERCENT`. Dua angka terpisah berarti nasabah dinyatakan mampu lalu
ditolak skor. Ada test yang mengunci ini juga.

**Skor otomatis.** Saat dokumen wajib terakhir diverifikasi, pengajuan diskor dan
masuk `UNDER_REVIEW` dalam satu transaksi. `POST /applications/:id/score`
tinggal untuk hitung ulang sebelum keputusan; sesudah keputusan ditolak.

**Permintaan revisi.** `REQUEST_REVISION` mengembalikan dokumen `VERIFIED` ke
`PENDING`, sehingga harus diverifikasi ulang sebelum diskor lagi. Verifikasi
hanya diterima saat `DOCUMENT_VERIFICATION`.

**Risiko HIGH.** Menyetujuinya wajib disertai `notes`.

**Peran akun** (dilayani service auth). `POST /users` dan `PATCH /users/:id/role` (ADMIN). ADMIN tidak
bisa mengubah perannya sendiri, dan nasabah yang punya pengajuan tidak bisa
diubah perannya supaya tidak bisa memutus pengajuannya sendiri. Mengubah peran
staf yang pernah memverifikasi atau memutus akan membuat `gry_cek_validasi`
aturan 9 menandai akunnya, karena view itu memeriksa peran saat ini.

**Periode dashboard.** `GET /dashboard/summary?from=&to=` menyaring berdasarkan
tanggal pengajuan dikirim. Untuk "periode berjalan", klien mengirim rentangnya.

**Hapus properti.** Ditolak selama ada pengajuan aktif (menonaktifkan juga).
Properti yang punya riwayat dijadikan `INACTIVE`; hanya yang belum pernah
dipakai yang dihapus.

**Foto utama properti.** `gry_uq_property_primary` hanya mengizinkan satu
`is_primary = 1` per properti, jadi foto utama lama diturunkan lebih dulu dalam
transaksi yang sama.

## Keamanan

- `role` dan `sub` hanya dibaca dari token, tidak pernah dari body atau query.
- Pengajuan milik orang lain membalas `404`, bukan `403`: `403` memberi tahu
  bahwa id itu ada, sehingga id berurutan bisa ditelusuri.
- Login membalas pesan yang sama untuk email tidak ada maupun password salah,
  dan tetap menjalankan satu perbandingan bcrypt supaya waktu responsnya juga
  tidak membedakan keduanya.
- `password_hash` tersimpan di properti privat pada entity `User`, sehingga
  tidak ikut terbawa `JSON.stringify`.
- CORS menyebut origin eksplisit, bukan `*` -- wildcard tidak bisa dipakai
  bersama `credentials: true`.

### Batas yang diketahui

Refresh token tidak disimpan di database, jadi logout tidak benar-benar
mencabutnya sebelum kedaluwarsa. Pencabutan sejati butuh tabel daftar token
berisi `jti` dan `revoked_at`, yang tidak ada di sebelas tabel schema ini.
Dinyatakan di sini supaya tidak ditemukan sebagai kejutan saat demo.

Jenis berkas unggahan diperiksa dari byte awalnya: dokumen nasabah PDF/JPG/PNG,
foto listing JPG/PNG. Ini memastikan jenisnya, bukan bahwa isinya bebas dari
muatan berbahaya.

## Penyimpanan berkas

Default (`STORAGE_PROVIDER=local` atau tidak diisi sama sekali): berkas
disimpan di `STORAGE_DIR` (default `./storage`) di disk mesin yang menjalankan
server. Tidak perlu setup apa pun, tapi berkasnya ikut hilang kalau server
dipindah atau di-deploy ke mesin lain -- cocok untuk development di laptop
sendiri, bukan untuk production.

`STORAGE_PROVIDER=supabase`: berkas disimpan di [Supabase
Storage](https://supabase.com/storage) (gratis, tanpa kartu kredit untuk
mulai). Setupnya:

1. Buat project gratis di https://supabase.com.
2. Di dashboard project, buka **Storage** > **New bucket**. Beri nama (misal
   `documents`) dan **pastikan diset Private** -- bucket publik berarti siapa
   pun yang tahu/tebak path-nya bisa mengunduh KTP dan slip gaji nasabah tanpa
   login.
3. Buka **Project Settings > API**, salin **Project URL** dan
   **service\_role key** (bukan `anon` key -- `anon` key tunduk ke Row Level
   Security, sedangkan aplikasi ini mengelola otorisasi sendiri di
   `routes/`, bukan lewat Supabase Auth).
4. Isi di `.env`:
   ```
   STORAGE_PROVIDER=supabase
   SUPABASE_URL=https://xxxxxxxx.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=...
   SUPABASE_STORAGE_BUCKET=documents
   ```
5. `npm install` untuk menarik `@supabase/supabase-js` (sudah ada di
   `package.json`, dimuat dinamis hanya kalau `STORAGE_PROVIDER=supabase` --
   kalau tetap pakai local, paket ini tidak pernah disentuh).

Keduanya mengimplementasikan kontrak `FileStorage` yang sama
(`integrations/storage/FileStorage.js`), jadi berganti provider tidak mengubah
satu baris pun di service, controller, atau route -- hanya `container.js`
yang tahu bedanya. `kolom file_url` tetap berupa kunci internal (nama
file/path di bucket), bukan URL yang bisa dibuka langsung; satu-satunya jalan
keluar berkas tetap endpoint ber-autentikasi seperti sebelumnya.

## Asisten dokumen AI (opsional)

`POST /applications/:id/documents/:docId/assist` (STAFF) memakai Gemini untuk
membaca KTP/slip gaji/NPWP yang diunggah nasabah, lalu membandingkan hasilnya
dengan data yang diisi nasabah sendiri di pengajuan. Hasilnya cuma **saran** --
daftar `findings` beserta `suggestion` (`MATCH`/`REVIEW_NEEDED`) untuk dibaca
staf sebelum dia memutuskan. Satu-satunya jalan mengubah `verification_status`
tetap `PATCH .../verify` seperti sebelumnya.

Untuk KTP dan NPWP, **setiap ekstraksi disimpan ke profil pemohon** di
`gry_app_users`, tanpa menunggu verifikasi staf. Jalankan
`sql/08-identitas-user.sql` sekali untuk menambah kolomnya. Field yang tidak
terbaca atau formatnya salah tidak menimpa nilai lama, dan nama akun tidak
diubah. Response menyertakan `savedToProfile`. Datanya hasil bacaan AI yang
belum tentu benar.

STAFF melihatnya di `GET /applications/:id` pada `applicant.identity`
(`ktp` dan `npwp`, `null` bila belum diekstrak). Pemilik pengajuan dan ADMIN
tidak menerima field tersebut.

Gemini dipilih karena API-nya gratis lewat Google AI Studio
(https://aistudio.google.com/apikey, tanpa kartu kredit). Isi `GEMINI_API_KEY`
di `.env` untuk mengaktifkan (lihat `.env.example`). Tanpa itu, aplikasi tetap
boot normal dan endpoint ini membalas `503 AI_UNAVAILABLE` -- fitur ini
sengaja dibuat opsional, bukan prasyarat untuk menjalankan API. `AI_MODEL`
opsional juga, default `gemini-3.5-flash-lite`.

Di tier gratis, Google menyatakan konten yang dikirim bisa dipakai untuk
meningkatkan produk mereka -- pertimbangkan ini karena dokumen yang dikirim
berisi data pribadi nasabah (NIK, gaji, NPWP). Untuk produksi, aktifkan
billing di project Google Cloud yang sama supaya datanya tidak dipakai untuk
training (tarifnya tetap sangat murah, bayar sesuai pemakaian).

Perlu `npm install` setelah menarik perubahan ini supaya `@google/genai`
terpasang.

Logika pencocokan (`rules/documentMatch.js`) murni dan diuji tanpa
AI maupun database di `test/unit/documentAssist.test.js`; yang memanggil
Gemini ada di `integrations/ai/GeminiDocumentExtractionService.js`, dimuat
secara dinamis dari `container.js` hanya saat `GEMINI_API_KEY` terisi --
kalau tidak, `npm test` tetap lulus tanpa paket itu perlu terpasang.

**Slip gaji** sengaja diberi perlakuan paling hati-hati karena formatnya
beda-beda antar perusahaan: model diminta memeriksa dulu apakah berkasnya
memang tampak seperti slip gaji (`isLikelyPayslip`), memisahkan gaji
bruto (`grossIncome`, informasional) dari gaji bersih/take-home pay
(`monthlyIncome`, yang dipakai membandingkan ke klaim nasabah), dan hasilnya
dipaksa `REVIEW_NEEDED` kalau `extractionConfidence` model sendiri `low` --
walau semua field yang terbaca kebetulan cocok dengan data pengajuan.

## Asisten AI untuk credit scoring (opsional)

Skor kredit (`rules/creditScoring.js`) TETAP sepenuhnya berbasis
aturan dan deterministik -- AI tidak pernah menghitung atau mengubah skor
maupun `risk_tier`. Ini sengaja: skor kredit adalah keputusan yang harus bisa
diaudit (kenapa pengajuan ini dapat 76?) dan konsisten dua kali dihitung
dengan input sama, dua hal yang tidak bisa dijamin model bahasa. Yang AI
bantu di sini murni lapisan penjelasan DI ATAS skor yang sudah ada:

- `GET /applications/:id/score/explain` -- menerjemahkan breakdown skor
  terakhir jadi narasi Bahasa Indonesia untuk staf non-teknis. Visibilitas
  sama seperti `GET /applications/:id/score` (nasabah pemilik pengajuan atau
  STAFF/ADMIN).
- `POST /applications/:id/decision/draft-notes` (STAFF, body `{ "action":
  "APPROVE"|"REJECT"|"REQUEST_REVISION" }`) -- menyusun draft teks untuk
  field `notes` di `POST /applications/:id/decision`. Paling berguna untuk
  APPROVE pada risiko HIGH, yang memang mewajibkan catatan justifikasi
  (lihat `DecideApplication`). Staf tetap membaca, mengedit, dan mengirim
  sendiri lewat endpoint decide yang sudah ada -- endpoint draft ini tidak
  pernah memanggil decide dan tidak menulis apa pun ke database.

Keduanya memakai Gemini lewat `GEMINI_API_KEY` yang sama dengan asisten
dokumen di atas (lihat `integrations/ai/GeminiCreditInsightService.js`),
tapi dirangkai sebagai kontrak terpisah (`CreditInsightService`) dan dimuat
dengan try/catch sendiri di `container.js` -- kegagalan salah satu fitur AI
tidak mematikan yang lain, dan tanpa `GEMINI_API_KEY` kedua endpoint di atas
membalas `503 AI_UNAVAILABLE` sementara proses skor & keputusan normal tetap
jalan seperti biasa. Diuji dengan tiruan (tanpa panggilan Gemini sungguhan)
di `test/unit/creditInsight.test.js`.

## Verifikasi identitas (Dukcapil)

`POST /applications/:id/identity-check` (STAFF, body `{ "nik": "..." }`)
memverifikasi NIK ke Dukcapil, lalu membandingkan nama & tanggal lahir yang
dikembalikan dengan data pengajuan. Hasilnya cuma **saran** -- `findings` +
`suggestion` (`MATCH`/`REVIEW_NEEDED`), sama seperti asisten dokumen AI di
atas. Endpoint ini tidak menulis apa pun ke database; `verification_status`
dokumen KTP tetap diubah lewat `PATCH .../documents/:docId/verify` seperti
biasa.

**Ini bukan API resmi gratis dari Dukcapil.** Tidak seperti Gemini/Supabase
yang tinggal isi API key, verifikasi NIK ke Dukcapil secara praktis hanya bisa
lewat vendor e-KYC berlisensi yang sudah punya kontrak kerja sama (PKS)
dengan Dukcapil/Kemendagri -- misalnya Verihubs, Privy, VIDA, atau Didit.
Perusahaan perlu jadi pelanggan salah satu vendor tersebut dulu; kontrak
`IdentityVerificationService` dan adapter contoh
`integrations/identity/HttpIdentityVerificationService.js` sudah disiapkan,
tapi bentuk request/response di adapter itu masih **template** yang perlu
disesuaikan dengan dokumentasi API vendor yang benar-benar dipakai. Isi
`EKYC_PROVIDER`/`EKYC_BASE_URL`/`EKYC_API_KEY` di `.env` untuk mengaktifkan
(lihat `.env.example`). Tanpa itu, aplikasi tetap boot normal dan endpoint ini
membalas `503 IDENTITY_VERIFICATION_UNAVAILABLE`.

NIK diterima lewat body request, bukan kolom tersimpan --
`gry_app_users`/`gry_applications` memang tidak punya kolom NIK (lihat
`sql/01-ddl.sql`), jadi tidak ada migrasi yang perlu dijalankan untuk fitur
ini.

**Mode mock (dummy) untuk demo/testing.** Set `EKYC_PROVIDER=mock` untuk
memakai `integrations/identity/MockIdentityVerificationService.js` --
tidak memanggil jaringan sama sekali, tidak butuh `EKYC_BASE_URL`/
`EKYC_API_KEY`, hanya menunggu ~3 detik (supaya responsnya terasa seperti
benar-benar sedang mengecek ke Dukcapil) lalu membalas data dummy sesuai
`EKYC_MOCK_SCENARIO`:

| `EKYC_MOCK_SCENARIO` | Dukcapil dibalas sebagai... | Hasil `suggestion` |
| --- | --- | --- |
| `match` (default) | NIK ditemukan, nama & tanggal lahir sama dengan data pengajuan | `MATCH` |
| `mismatch` | NIK ditemukan, tapi nama berbeda dari akun nasabah | `REVIEW_NEEDED` |
| `not_found` | NIK tidak ditemukan sama sekali | `REVIEW_NEEDED` |

## Cek riwayat kredit (SLIK/biro kredit)

`POST /applications/:id/credit-bureau-check` (STAFF, body `{ "nik": "..." }`)
mengecek riwayat kredit nasabah ke biro kredit, lalu menafsirkan skala
kolektibilitas OJK/SLIK (1 Lancar s/d 5 Macet) jadi `findings` +
`suggestion`. Ini **tambahan di luar** skor kredit yang sudah dihitung
deterministik oleh `rules/creditScoring.js` -- sama sekali tidak
mengubah angka skor, `risk_tier`, atau keputusan APPROVE/REJECT, dan tidak
menulis apa pun ke database.

**Ini bukan akses langsung ke SLIK OJK.** SLIK (Sistem Layanan Informasi
Keuangan) hanya bisa diakses langsung sebagai **Pelapor** -- Lembaga Jasa
Keuangan yang terdaftar resmi di OJK (lihat POJK 18/2017 dan perubahannya).
Itu proses registrasi legal/regulasi perusahaan, bukan tugas coding, dan
portal konsumen `iDebku` (idebku.ojk.go.id) hanya untuk individu mengecek
riwayat dirinya sendiri, bukan API B2B. Sebelum perusahaan terdaftar sebagai
Pelapor, alternatif yang realistis adalah biro kredit berlisensi seperti
**Pefindo Biro Kredit**, atau agregator yang sudah menjadi Pelapor dan
menjual aksesnya kembali. Kontrak `CreditBureauService` dan adapter contoh
`integrations/creditbureau/HttpCreditBureauService.js` sudah disiapkan,
tapi sama seperti verifikasi identitas di atas, bentuk request/response-nya
masih **template** yang perlu disesuaikan dengan API provider yang benar-
benar dipakai. Isi `SLIK_OJK_PROVIDER`/`SLIK_OJK_BASE_URL`/
`SLIK_OJK_API_KEY` di `.env` untuk mengaktifkan (lihat `.env.example`) --
nama env var-nya `SLIK_OJK_*` karena itu yang dituju secara produk, walau
provider yang sebenarnya dipasang di baliknya bisa jadi Pefindo atau
agregator lain, bukan API resmi SLIK OJK langsung (lihat penjelasan di
atas). Tanpa itu, aplikasi tetap boot normal dan endpoint ini membalas
`503 CREDIT_BUREAU_UNAVAILABLE`.

NIK diterima lewat body request, dengan alasan yang sama seperti verifikasi
identitas di atas.

**Mode mock (dummy) untuk demo/testing**, sama seperti verifikasi identitas
di atas. Set `SLIK_OJK_PROVIDER=mock` untuk memakai
`integrations/creditbureau/MockCreditBureauService.js` -- tidak memanggil
jaringan, tidak butuh `SLIK_OJK_BASE_URL`/`SLIK_OJK_API_KEY`,
hanya menunggu ~3 detik lalu membalas data dummy sesuai
`SLIK_OJK_MOCK_SCENARIO`:

| `SLIK_OJK_MOCK_SCENARIO` | Biro kredit dibalas sebagai... | Hasil `suggestion` |
| --- | --- | --- |
| `clean` (default) | Tidak ada fasilitas aktif, kolektibilitas 1/Lancar | `MATCH` |
| `bad_debt` | Kolektibilitas 5/Macet, ada tunggakan aktif | `REVIEW_NEEDED` |

## Event & notifikasi email (RabbitMQ)

Setiap perubahan status pengajuan memicu email ke pemohon, dikirim oleh
**notification-service** (`../notification`). bhap-api tidak mengirim email
sendiri; ia hanya menerbitkan event.

```
request ──► transaksi Oracle: UPDATE status + INSERT gry_status_history
                              + INSERT gry_outbox_events   (satu commit)
relay (di proses ini, tiap 2 detik) ──► RabbitMQ exchange bhap.events
                                         routing key application.status_changed
                                                  ──► notification-service ──► email
```

- **Outbox, bukan publish langsung.** Event ditulis di transaksi yang sama
  dengan perubahan statusnya (`statusHistoryRepository.create`), jadi tidak ada
  status berubah tanpa event, atau event untuk transaksi yang batal. RabbitMQ
  mati? Event menunggu di `gry_outbox_events` dan terkirim setelah tersambung
  lagi.
- **At-least-once.** Event bisa terkirim dua kali; notification-service
  menyaring lewat `eventId`.
- **traceId** request ikut di event, jadi satu traceId bisa diikuti di Grafana
  dari request sampai email terkirim.
- Payload berisi nomor pengajuan, status lama/baru, dan nama + email pemohon.
  Catatan staf sengaja tidak ikut.
- `RABBITMQ_URL` kosong: bhap-api tetap jalan, event menumpuk di outbox.

**Wajib sebelum menjalankan versi ini:** `sql/11-outbox.sql`. Tanpa tabel
`gry_outbox_events`, setiap perubahan status gagal (sengaja: lebih baik gagal
daripada status berubah tanpa notifikasi).

## Pengumuman (Cloud Firestore)

Pengumuman untuk nasabah (`/announcements`, grup R) disimpan di **Cloud
Firestore**, satu-satunya data yang tidak ada di Oracle. Aplikasi membacanya
langsung dari Firestore, jadi pengumuman baru tampil tanpa refresh.

```
ADMIN ──R3──► announcementService ──► Firestore announcements/{id} ──► listener aplikasi
                     └──► gry_outbox_events (announcement.published) ──► notification-service ──► FCM topik
```

- **Kenapa Firestore:** isinya konten publik tanpa relasi ke tabel lain dan
  tanpa data pribadi, dan butuh pembaruan real-time ke aplikasi. Tidak ada data
  yang tersimpan ganda, jadi tidak ada yang perlu disinkronkan.
- **Tanpa firebase-admin.** `integrations/firebase/FirestoreClient.js`
  memanggil REST API Firestore; login lewat service account yang
  ditandatangani `node:crypto` (pola yang sama dengan push di
  notification-service).
- **Aplikasi hanya membaca.** `../firebase/firestore.rules` mengizinkan baca
  dokumen aktif dan menolak semua penulisan. bhap-api menulis lewat IAM
  service account, yang tidak melewati aturan itu.
- **Opsional.** Tanpa `FIREBASE_SERVICE_ACCOUNT_FILE`, bhap-api tetap boot dan
  hanya endpoint pengumuman yang menjawab 503.
- **Push tidak menahan pengumuman.** Event outbox ditulis setelah dokumen
  Firestore tersimpan, di luar transaksi (Firestore tidak ikut transaksi
  Oracle). Gagal mencatat event hanya membuat `pushQueued: false`.

Penyiapan proyek Firebase (database, aturan, index, izin) dan contoh kode
aplikasi: [docs/PENGUMUMAN-FIRESTORE.md](../docs/PENGUMUMAN-FIRESTORE.md).

## Catatan produk

Keputusan memakai dua tangan (dokumen 33/35): analis (`STAFF`) memberi
rekomendasi (`UNDER_REVIEW -> PENDING_APPROVAL`), pemutus (`APPROVER`) memutus
(`APPROVED`, dikembalikan ke analis, atau `REJECTED`), lalu Administrasi Kredit
(`CREDIT_ADMIN`) menjadwalkan akad dan menerbitkan SPK (`AKAD_SCHEDULED`) sampai
akad selesai (`COMPLETED`). Petugas cabang hanya melihat pengajuan cabangnya
(lainnya 404); nasabah tidak pernah melihat `PENDING_APPROVAL` (tampil
`UNDER_REVIEW`) maupun catatan analis dan pemutus.

Pengecekan SLIK/biro kredit dan verifikasi Dukcapil di atas sifatnya opsional
dan terpisah dari alur keputusan utama; taksasi agunan dan pemeriksaan
legalitas belum ada. SPK adalah dokumen prototipe, bukan dokumen resmi BNI.

## Yang belum ada

Properti berkuota berubah menjadi `SOLD` otomatis saat pemutus menyetujui unit
terakhirnya (tercatat di audit). Properti tanpa kuota tetap diubah manual lewat
`PATCH /properties/:id/status`. Libur nasional tidak diperhitungkan dalam
aturan jadwal akad.

## Dependensi

`bcryptjs`, bukan `bcrypt`: keduanya menghasilkan hash yang sama, tapi `bcrypt`
adalah modul native yang perlu node-gyp dan toolchain C++ -- langkah yang paling
sering gagal di laptop Windows.

`sequelize` dipasang pada `^6.37` (dialect `oracle`, memakai `oracledb` yang
sama lewat `dialectModule`). `oracledb` dipasang pada `^6.9.0`. Versi 26.x sudah tersedia dan boleh dipakai;
Thin mode sudah menjadi bawaan sejak 6.0 dan mensyaratkan Oracle Database 12.1
atau lebih baru, jadi tidak perlu memasang Oracle Instant Client.

## SQL

`sql/` berisi berkas lab sesi 22 dan 23 yang menjadi sumber kebenaran schema.
Kalau ada selisih antara kode dan DDL, DDL yang benar.

| Berkas | Isi |
| --- | --- |
| `00-run-all.sql` | Membangun ulang dari nol; jalankan dengan F5 |
| `01-ddl.sql` | 11 tabel, constraint, index, sequence |
| `02-seed.sql` | Data contoh berpenanda `SIM-` |
| `03-test-invalid.sql` | 13 perintah yang harus ditolak database |
| `04-test-data.sql` | 50.000 baris `UJI-` untuk uji performa |
| `05-laporan.sql` | 4 view: ringkasan, data tanpa pasangan, validasi, query utama |
| `06-transaksi.sql` | Proses keputusan sebagai satu transaksi |
| `07-index.sql` | Index query utama beserta bukti plan |
| `09-identitas-pemohon.sql` | Tabel `gry_applicant_identities` (data KTP/NPWP pemohon) |
| `10-hapus-identitas-lama.sql` | Hapus kolom identitas lama di `gry_app_users` (setelah 09 terbukti) |
| `11-outbox.sql` | Tabel `gry_outbox_events` untuk event ke RabbitMQ |
| `12-handoff.sql`, `13-seed-handoff.sql` | Skema dan data SIM API Handoff (cabang, parameter, audit, notifikasi, …) |
| `14-devices.sql` | Tabel `gry_devices` (token push) |
| `15-property-detail.sql` | Informasi properti dan `gry_property_facilities` (F2) |
| `16-fe-requests.sql` | Kuota unit, koordinat properti/cabang, konfirmasi wondr sebelum pengajuan, perbaikan data SIM (skor, NIK, berkas) |
| `17-developer-profile.sql` | Kolom `description` dan `logo_key` developer. Wajib sebelum bhap-api versi ini menyala |
| `18-seed-katalog-publik.sql` | 4 developer dan 7 properti asli dari sumber publik (sumber dan batasannya di kepala berkas) |
| `19-rate-effective-date.sql` | Merapikan `effective_date` produk bunga yang tersimpan dengan jam, dan DEFAULT kolom menjadi `TRUNC(SYSDATE)` (ADM-025). Tidak wajib, aman diulang |
