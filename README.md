# BHAP API

API platform KPR BHAP by BNI. Express + Oracle Database Free 23ai + JWT, dengan
clean architecture.

## Menjalankan

```bash
npm install
cp .env.example .env        # lalu isi JWT_SECRET, DB_PASSWORD, ORACLE_PWD
npm run db:up               # Oracle container; pertama kali butuh ~5 menit
# jalankan sql/00-run-all.sql lewat SQL Developer atau VS Code
npm run dev
```

Bangkitkan `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Cek API hidup: `curl http://localhost:3000/api/v1/health`

Test lapisan domain berjalan tanpa database dan tanpa npm install:

```bash
node --test test/unit/domain.test.js
```

## Mencoba endpoint

Swagger UI ada di `http://localhost:3000/api/v1/docs/` (JSON mentahnya di
`/docs/openapi.json`), tidak dipasang saat `NODE_ENV=production`. Dokumennya
disusun dari router dan skema zod yang sedang berjalan. Saat menambah route,
tambahkan ringkasannya di `interfaces/http/docs/operations.js`; kalau lupa,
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

## Navigasi di VS Code

`jsconfig.json` dan anotasi JSDoc di setiap konstruktor membuat Ctrl+Click
bekerja menembus dependency injection. Tanpa itu, `this.applications.findById()`
hanya parameter tanpa tipe dan editor tidak tahu harus melompat ke mana.

| Tombol | Hasil |
| --- | --- |
| `F12` atau Ctrl+Click | Lompat ke definisi |
| `Alt+F12` | Intip definisi tanpa pindah berkas |
| `Shift+F12` | Semua tempat yang memanggilnya |
| `Ctrl+F12` | Semua implementasi sebuah port |
| `Ctrl+T` | Cari nama kelas atau fungsi di seluruh proyek |
| `Ctrl+Shift+O` | Daftar isi berkas yang sedang dibuka |

Alur menelusuri yang khas di proyek ini: dari use case, Ctrl+Click pada
`this.applications.findById` mendarat di
`domain/repositories/ApplicationRepository.js` -- kontraknya,
bukan SQL-nya. Dari situ `Ctrl+F12` pada nama metodenya memunculkan
implementasi Oracle-nya. Dua lompatan, dan itu memang bentuk arsitekturnya:
use case sengaja tidak tahu Oracle, jadi editor pun tidak bisa melompat
langsung ke sana.

Jalankan `npm install` lebih dulu. `@types/*` di devDependencies yang membuat
hover pada `req`, `res`, dan `oracledb` berisi keterangan.

## Clean architecture

Empat lapisan ditambah `main/`. Aturannya satu: **`require` hanya boleh menunjuk
ke lapisan yang sama atau lebih ke dalam.**

| Lapisan | Isi | Boleh `require` |
| --- | --- | --- |
| `domain/` | entity, aturan bisnis, kontrak repository | `domain` |
| `application/` | use case dan port layanan teknis | `application`, `domain` |
| `infrastructure/` | Oracle, JWT, bcrypt, berkas di disk | `infrastructure`, `application`, `domain` |
| `interfaces/` | Express: route, controller, middleware, validator | `interfaces`, `application`, `domain` |
| `main/` | composition root, konfigurasi, titik masuk | semuanya |

`src/main/container.js` adalah composition root -- satu-satunya berkas yang
memasangkan implementasi konkret ke port.

`npm test` menjalankan test domain, use case, HTTP, dan arsitektur tanpa database
menyala.
`test/architecture.test.js` gagal kalau ada `require` yang melanggar tabel di
atas, atau kalau `domain/` dan `application/` memakai paket npm. Mengganti Oracle
berarti menulis repository baru dan mengubah `container.js` serta `server.js`
(pool koneksi) -- `domain/` dan `application/` tidak ikut berubah.

```
src/
├── main/
│   ├── server.js            titik masuk: pool dulu, baru listen
│   ├── app.js               perakitan Express
│   ├── container.js         composition root
│   └── config/env.js        satu-satunya pembaca process.env
├── domain/
│   ├── constants.js         nilai yang juga dijaga CHECK di 01-ddl.sql
│   ├── entities/            User, Application
│   ├── errors/              hierarki error yang membawa `code`
│   ├── repositories/        kontrak akses data, satu berkas per kontrak
│   ├── services/            anuitas, credit scoring, status machine
│   └── shared/              helper kontrak abstrak
├── application/
│   ├── ports/               UnitOfWork, PasswordHasher, TokenService, FileStorage
│   ├── shared/              helper yang dipakai lintas fitur
│   └── use-cases/<fitur>/   satu berkas per use case, index.js sebagai pintu masuk
├── infrastructure/
│   ├── database/oracle/     pool, mapper, unit of work, terjemahan error ORA
│   ├── repositories/oracle/ implementasi kontrak, satu berkas per tabel/area
│   ├── security/            JWT, bcrypt
│   └── storage/             berkas di disk
└── interfaces/http/
    ├── controllers/         satu per fitur
    ├── routes/              satu *.routes.js per fitur, dirakit di index.js
    ├── validators/          satu *.schemas.js per fitur
    ├── middlewares/         auth, upload, validasi, rate limit, error handler
    ├── presenters/          bentuk response
    └── constants.js         batas unggahan dan paginasi
test/
├── architecture.test.js     aturan dependensi
├── unit/                    aturan bisnis dan use case dengan repository tiruan
└── http/                    unggahan dan penyajian foto lewat Express
```

### Menambah fitur

1. Aturan bisnis di `domain/`, dan kontrak repository bila butuh data baru.
2. Use case di `application/use-cases/<fitur>/`.
3. Implementasi repository di `infrastructure/repositories/oracle/`.
4. Skema, controller, dan route di `interfaces/http/`.
5. Sambungkan di `main/container.js`.

## Hal yang mudah salah, dan sudah ditangani

**Kolom CLOB tidak kembali sebagai string.** Ada dua di schema ini:
`gry_properties.description` dan `gry_scores.breakdown_json`. Tanpa
`oracledb.fetchAsString = [oracledb.CLOB]`, keduanya kembali sebagai objek Lob
dan JSON response berisi `{}` tanpa satu pun pesan error. Dipasang sekali di
`infrastructure/database/oracle/connection.js`.

**Nama kolom kembali sebagai HURUF BESAR.** Diterjemahkan sekali oleh
`toCamel()` di `mapper.js`, bukan lewat alias yang diketik ulang di tiap query.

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

**Peran akun.** `POST /users` dan `PATCH /users/:id/role` (ADMIN). ADMIN tidak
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

Jenis berkas unggahan diperiksa dari byte awalnya: dokumen nasabah PDF/JPG, foto
listing JPG/PNG. Ini memastikan jenisnya, bukan bahwa isinya bebas dari muatan
berbahaya.

## Catatan produk

`APPROVED` di sistem ini berarti **persetujuan awal**, bukan persetujuan kredit
final. Belum ada pengecekan SLIK, taksasi agunan, pemeriksaan legalitas, maupun
komite kredit. Gunakan label "persetujuan awal" di web dan mobile.

## Yang belum ada

Selain itu, properti tidak otomatis berubah menjadi `SOLD` ketika pengajuannya
disetujui. Di sistem nyata itu keputusan bisnis (satu rumah bisa punya beberapa
pengajuan yang bersaing), jadi sengaja dibiarkan manual lewat
`PATCH /properties/:id/status`.

## Dependensi

`bcryptjs`, bukan `bcrypt`: keduanya menghasilkan hash yang sama, tapi `bcrypt`
adalah modul native yang perlu node-gyp dan toolchain C++ -- langkah yang paling
sering gagal di laptop Windows.

`oracledb` dipasang pada `^6.9.0`. Versi 26.x sudah tersedia dan boleh dipakai;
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
