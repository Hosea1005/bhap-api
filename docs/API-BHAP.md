# API BHAP — Referensi Kontrak v1

Kontrak API backend BHAP (KPR) untuk klien web, mobile, dan dashboard, sesuai
**API Handoff BHAP v1.0** (61 endpoint, A1–Q1), ditambah role **Pemutus Kredit** dan
**Administrasi Kredit** (dokumen 33/35: L3, AK1–AK4). Dokumen ini menjelaskan apa
yang **sudah berjalan** di backend, termasuk bagian yang berbeda dari handoff
atau masih terbuka (lihat [§11](#11-catatan-implementasi-dan-hal-yang-masih-terbuka)).

> Endpoint akad dan SPK disebut **R1–R4** di dokumen 35. Di sini dan di Postman
> diberi ID **AK1–AK4** supaya tidak tertukar dengan grup **R Pengumuman**.

Untuk mencoba langsung: impor `BHAP API v1 (Handoff).postman_collection.json`
di root repo (lihat [§13](#13-postman)).

Daftar isi

1. [Base URL dan layanan](#1-base-url-dan-layanan)
2. [Konvensi](#2-konvensi)
3. [Autentikasi](#3-autentikasi)
4. [Peran](#4-peran)
5. [Katalog endpoint](#5-katalog-endpoint)
6. [Rincian per grup](#6-rincian-per-grup)
7. [Alur status pengajuan](#7-alur-status-pengajuan)
8. [Enum](#8-enum)
9. [Kode error](#9-kode-error)
10. [Waktu dan tanggal](#10-waktu-dan-tanggal)
11. [Catatan implementasi dan hal yang masih terbuka](#11-catatan-implementasi-dan-hal-yang-masih-terbuka)
12. [Endpoint di luar handoff](#12-endpoint-di-luar-handoff)
13. [Postman](#13-postman)

---

## 1. Base URL dan layanan

Semua klien memanggil **gateway**: `http://localhost:8080/api/v1` (dev).

| Path | Diteruskan ke | Isi |
|---|---|---|
| `/api/v1/auth/**` | service **auth** (Spring Boot, :3001) | register, login, refresh, logout |
| `/api/v1/users`, `/api/v1/users/**` | service **auth** | profil, persetujuan data, administrasi akun |
| `/api/v1/**` lainnya | **bhap-api** (Node, :3000) | properti, simulasi, pengajuan, dokumen, dashboard, dll. |

Gateway juga yang menjawab 429 (batas login per IP), 413 (body terlalu besar),
dan 503 (service di belakangnya mati), dengan amplop error yang sama.

Swagger bhap-api (dev): `http://localhost:3000/api/v1/docs/`.

## 2. Konvensi

**Respons sukses**

| Bentuk | Kapan | Contoh |
|---|---|---|
| `{ "data": {…} }` | satu objek | detail, hasil buat/ubah |
| `{ "data": […], "meta": {…} }` | daftar berpaginasi | I2, B4, N1, P1 |
| `{ "data": […] }` | daftar tanpa paginasi | D1, G1, F3, F10, O2 |
| `204 No Content` | tanpa body | A4, F9, N2, N3, hapus simulasi |

`meta` paginasi: `{ "page": 1, "pageSize": 10, "total": 42, "totalPages": 5 }`.
Query `page` mulai dari 1.

**Respons gagal** (semua service dan gateway):

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "DP maksimal 100.",
    "details": [
      { "field": "dpPercentage", "issue": "too_big", "message": "DP maksimal 100." },
      { "field": "propertyPrice", "issue": "custom", "message": "Pilih properti atau isi harga properti." }
    ],
    "traceId": "a9bd6022b9d0ec5eb71a21e0b5dea73a"
  }
}
```

- `details` hanya ada untuk error per field. `field` memakai camelCase sesuai body request.
- `message` sudah berbahasa Indonesia dengan sapaan "kamu" dan aman ditampilkan ke nasabah.
- Sertakan `traceId` saat melaporkan masalah; nilainya sama di log gateway dan service.

**Tipe nilai**

- ID: integer, bernama `<tabel>Id` (`applicationsId`, `propertiesId`, `ratesId`, …).
- Uang: integer rupiah (`price`, `loanAmount`, `monthlyInstallment`).
- Persen: number (`interestRate: 7.25`, `dpPercentage: 20`, `approvalRate: 66.7`).
- Waktu: ISO-8601 UTC (`"2026-12-02T06:55:08.834Z"`). Tanggal saja: `"YYYY-MM-DD"`. Lihat [§10](#10-waktu-dan-tanggal).
- Field yang tidak ada nilainya dikirim `null`, bukan dihilangkan.

## 3. Autentikasi

1. **Login (A2)** mengembalikan `accessToken` (JWT, berlaku 15 menit),
   `refreshToken`, `expiresIn` (detik), dan `user`.
   - Web: refresh token juga dikirim sebagai cookie `httpOnly` (path `/api/v1/auth`).
   - Mobile: simpan `refreshToken` dari body.
2. Kirim access token di setiap request: `Authorization: Bearer <accessToken>`.
3. **401 TOKEN_EXPIRED** → panggil **A3 refresh** sekali, lalu ulangi request.
   Refresh token **berotasi**: setiap refresh menghasilkan token baru dan yang lama langsung tidak berlaku.
4. **401 TOKEN_INVALID / TOKEN_MISSING** → arahkan ke login.
5. **Logout (A4)** **wajib** membawa access token. Refresh token (dari cookie atau
   body) hanya dicabut bila milik akun yang sama. Respons 204.
   Bila access token sudah kedaluwarsa, refresh dulu lalu logout.

Peran (`role`) dan `appUsersId` selalu diambil dari token, tidak pernah dari body.
Ganti password dan penonaktifan akun mencabut semua sesi user tersebut.

## 4. Peran

| Peran | Sebutan | Bisa |
|---|---|---|
| Publik | – | properti, developer ringkas, cabang, bunga, parameter & simulasi tanpa simpan, register, login |
| **NASABAH** | Pemohon | profil, persetujuan data (C1), prefill wondr (B3), simulasi tersimpan, pengajuan & dokumen miliknya, konfirmasi wondr, jadwal akad & SPK miliknya, notifikasi, perangkat |
| **STAFF** | Analis Kredit | verifikasi dokumen, skor, **merekomendasikan** ke pemutus, menolak, minta perbaikan dokumen (L1), dashboard (kecuali O3) |
| **APPROVER** | Pemutus Kredit | **keputusan akhir** atas pengajuan `PENDING_APPROVAL` (L3): setujui, kembalikan ke analis, tolak. Baca pengajuan, dokumen, skor |
| **CREDIT_ADMIN** | Administrasi Kredit | jadwal akad, ubah jadwal, tandai selesai, terbitkan SPK (AK1–AK2). Baca pengajuan, dokumen, skor |
| **ADMIN** | Admin pusat | master data (cabang, developer, properti, bunga, parameter), akun, dashboard lengkap, audit log. **Tidak memutus pengajuan** (L1/L3 → 403), tidak membuka berkas pribadi (J3, AK4 → 403) |

- `STAFF`, `APPROVER`, `CREDIT_ADMIN` disebut **petugas cabang**: wajib punya cabang (B6/B7 → 400 field
  `branchesId` bila kosong) dan **hanya melihat pengajuan cabangnya**. Pengajuan cabang lain dijawab 404 di
  semua endpoint; `branchesId` di query tidak bisa memperluasnya. Petugas tanpa cabang tidak melihat apa pun.
- Cabang pengajuan = cabang yang dipilih nasabah di I1. Semua petugas di cabang itu melihat antrean yang sama
  (belum ada penugasan per petugas).
- Role dan cabang dibaca dari database di setiap request: perubahan oleh ADMIN langsung berlaku.
- Data milik nasabah lain dijawab **404** (bukan 403), supaya keberadaannya tidak bocor.
- Satu akun satu role. Pemutus tidak boleh memutus pengajuan yang ia rekomendasikan sendiri (403 `SAME_REVIEWER`).

## 5. Katalog endpoint

Kolom *Sukses* adalah kode HTTP jika berhasil. *Petugas* = STAFF, APPROVER, CREDIT_ADMIN.

| ID | Method & path | Peran | Sukses |
|---|---|---|---|
| A1 | `POST /auth/register` | Publik | 201 |
| A2 | `POST /auth/login` | Publik | 200 |
| A3 | `POST /auth/refresh` | Publik (refresh token) | 200 |
| A4 | `POST /auth/logout` | Semua (access token wajib) | 204 |
| B1 | `GET /users/me` | Semua | 200 |
| B2 | `PATCH /users/me` | Semua | 200 |
| B3 | `GET /users/me/wondr-profile` | NASABAH (sudah C1) | 200 |
| B4 | `GET /users` | ADMIN | 200 |
| B5 | `PATCH /users/{id}/status` | ADMIN | 200 |
| B6 | `POST /users` | ADMIN | 201 |
| B7 | `PATCH /users/{id}` | ADMIN | 200 |
| C1 | `PATCH /users/me/consent` | NASABAH | 200 |
| D1 | `GET /branches` | Publik | 200 |
| D2 | `POST /branches` | ADMIN | 201 |
| D3 | `PATCH /branches/{id}` | ADMIN | 200 |
| E1 | `GET /developers` | Publik (ringkas) / STAFF, ADMIN (lengkap) | 200 |
| E2 | `POST /developers` | ADMIN | 201 |
| E3 | `PATCH /developers/{id}` | ADMIN | 200 |
| E4 | `POST /developers/{id}/logo` | ADMIN | 200 |
| E5 | `DELETE /developers/{id}/logo` | ADMIN | 204 |
| E6 | `GET /developers/{id}/logo/file` | Publik | 200 (berkas) |
| F1 | `GET /properties` | Publik | 200 |
| F2 | `GET /properties/{id}` | Publik | 200 |
| F3 | `GET /properties/{id}/images` | Publik | 200 |
| F4 | `POST /properties` | ADMIN | 201 |
| F5 | `PATCH /properties/{id}` | ADMIN | 200 |
| F6 | `PATCH /properties/{id}/status` | ADMIN | 200 |
| F7 | `POST /properties/{id}/images` | ADMIN | 201 |
| F8 | `PATCH /properties/{id}/images/{imageId}/primary` | ADMIN | 200 |
| F9 | `DELETE /properties/{id}/images/{imageId}` | ADMIN | 204 |
| F10 | `GET /properties/locations` | Publik | 200 |
| G1 | `GET /rates` | Publik | 200 |
| G2 | `POST /rates` | ADMIN | 201 |
| G3 | `PATCH /rates/{id}` | ADMIN | 200 |
| G4 | `GET /simulation-parameters` | Publik | 200 |
| G5 | `PATCH /simulation-parameters` | ADMIN | 200 |
| H1 | `POST /simulations/installment` | Publik | 200 |
| H2 | `POST /simulations/affordability` | Publik | 200 |
| H3 | `POST /simulations` | NASABAH | 201 |
| I0 | `POST /confirmations` | NASABAH | 201 |
| I0b | `GET /confirmations/{confirmationId}` | NASABAH (pemilik) | 200 |
| I1 | `POST /applications` | NASABAH (sudah C1) | 201 |
| I2 | `GET /applications` | NASABAH (miliknya), petugas (cabangnya), ADMIN | 200 |
| I3 | `GET /applications/{id}` | Pemilik, petugas (cabangnya), ADMIN | 200 |
| I4 | `POST /applications/{id}/confirmations` | Pemilik | 201 |
| I5 | `GET /applications/{id}/confirmations/{confirmationId}` | Pemilik | 200 |
| I6 | `GET /applications/{id}/prediction` | Pemilik, petugas (cabangnya), ADMIN | 200 |
| J0 | `POST /documents/extract` | NASABAH | 200 |
| J1 | `POST /applications/{id}/documents` | Pemilik | 201 |
| J2 | `GET /applications/{id}/documents` | Pemilik, petugas (cabangnya) | 200 |
| J3 | `GET /applications/{id}/documents/{docId}/file` | Pemilik, petugas (cabangnya) | 200 (berkas) |
| J4 | `PATCH /applications/{id}/documents/{docId}/verify` | STAFF (cabangnya) | 200 |
| J5 | `POST /applications/{id}/revision-submissions` | Pemilik | 200 |
| K1 | `POST /applications/{id}/score` | STAFF (cabangnya) | 201 |
| K2 | `GET /applications/{id}/score` | Pemilik, petugas (cabangnya), ADMIN | 200 |
| L1 | `POST /applications/{id}/decision` | **STAFF saja** (rekomendasi analis) | 200 |
| L3 | `POST /applications/{id}/approval` | **APPROVER saja** (keputusan pemutus) | 200 |
| M1 | `GET /applications/{id}/timeline` | Pemilik, petugas (cabangnya), ADMIN | 200 |
| AK1 | `POST /applications/{id}/akad` | CREDIT_ADMIN | 201 |
| AK2 | `PATCH /applications/{id}/akad` | CREDIT_ADMIN | 200 |
| AK3 | `GET /applications/{id}/akad` | Pemilik, petugas (cabangnya), ADMIN | 200 |
| AK4 | `GET /applications/{id}/credit-letter` | Pemilik, petugas (cabangnya); **ADMIN → 403** | 200 (PDF) |
| N1 | `GET /notifications` | NASABAH | 200 |
| N2 | `PATCH /notifications/{id}/read` | NASABAH | 204 |
| N3 | `PATCH /notifications/read-all` | NASABAH | 204 |
| N4 | `GET /notifications/unread-count` | NASABAH | 200 |
| N5 | `POST /devices` | NASABAH | 201 |
| N6 | `DELETE /devices/{pushToken}` | NASABAH | 204 |
| O1 | `GET /dashboard/summary` | petugas (cabangnya), ADMIN | 200 |
| O2 | `GET /dashboard/by-city` | petugas (cabangnya), ADMIN | 200 |
| O3 | `GET /dashboard/attention` | ADMIN | 200 |
| O4 | `GET /dashboard/by-branch` | petugas (cabangnya), ADMIN | 200 |
| P1 | `GET /audit-logs` | ADMIN | 200 |
| Q1 | `GET /health` | Publik | 200 / 503 |
| R1 | `GET /announcements` | Publik (ADMIN: semua) | 200 |
| R2 | `GET /announcements/{id}` | Publik (ADMIN: semua) | 200 |
| R3 | `POST /announcements` | ADMIN | 201 |
| R4 | `PATCH /announcements/{id}` | ADMIN | 200 |
| R5 | `DELETE /announcements/{id}` | ADMIN | 204 |

## 6. Rincian per grup

Notasi field: **wajib** ditandai `*`; selain itu opsional.

### A. Auth

**A1 register** — `name*` (3–150), `email*`, `password*` (8–100), `phone` (8–15 digit).
Akun selalu NASABAH. Respons: objek user (bentuk B1). 409 DUPLICATE bila email sudah dipakai.
Bila berhasil, auth menulis event `user.registered` ke `gry_auth_outbox_events` (outbox milik auth)
dalam transaksi yang sama; relay milik auth sendiri meneruskannya ke RabbitMQ (tidak bergantung pada bhap-api) dan service notification mengirim email "Registrasi akun
BHAP KPR BNI berhasil" (template `USER_REGISTERED`). Email dikirim asinkron, jadi respons 201 tidak
menunggu SMTP, dan kegagalan SMTP tidak membatalkan registrasi.

**A2 login** — `email*`, `password*`. 401 CREDENTIALS_INVALID (email tak terdaftar atau password salah), 403 ACCOUNT_INACTIVE (password benar tetapi akun dinonaktifkan admin), 429 RATE_LIMITED.

**A3 refresh** — `refreshToken` di body (mobile) atau cookie (web). Respons: `accessToken`, `refreshToken`, `expiresIn`.

**A4 logout** — header `Authorization` wajib; `refreshToken` di body (mobile) atau cookie (web). 204.

### B–C. Pengguna dan profil

**B1** contoh respons:

```json
{ "data": {
  "appUsersId": 4, "name": "SIM Andi Pratama", "nickname": "Andi", "email": "andi@example.com",
  "role": "NASABAH", "phone": "081200001111", "isActive": true,
  "createdAt": "2026-12-02T02:05:34.205Z", "updatedAt": "2026-12-09T01:40:37.880Z",
  "dataConsentAt": "2026-12-02T02:05:34.205Z",
  "preferredBranch": { "branchesId": 1, "name": "KC Bekasi (dummy)" },
  "lastLoginAt": "2026-12-10T02:12:08.622Z", "branch": null, "invitationStatus": null
} }
```

`branch` terisi untuk STAFF (cabang tugas). `invitationStatus` hanya untuk akun undangan (`PENDING`/`ACCEPTED`).

**B2** — `name`, `phone`, `preferredBranchesId` (minimal satu; `null` menghapus cabang pilihan).

**C1** — `dataConsent*` (boolean). `true` mengisi `dataConsentAt`; `false` mencabut.

**B3** — prefill form pengajuan, dari data nasabah yang login:

```json
{ "data": {
  "nikMasked": "3171 •••• •••• 0123", "accountMasked": "•••• 7801", "birthDate": "1986-02-18",
  "address": "JL. PASTI CEPAT A7/66, RT/RW 007/008, PEGADUNGAN, KALIDERES",
  "maritalStatus": "MENIKAH", "companyName": null,
  "phoneMasked": "0812 •••• 1111", "emailMasked": "and•••@example.com"
} }
```

Sumber: pengajuan terakhir (didahulukan), lalu identitas hasil baca KTP, lalu akun.
`accountMasked` dari `gry_app_users.account_number` (terenkripsi; auth `sql/05-wondr-account.sql`), `null` bila belum diisi.
NIK dan nomor rekening utuh tidak pernah dikirim. Field tanpa sumber bernilai `null`. 403 CONSENT_REQUIRED bila C1 belum.

**B4** — query `role`, `isActive`, `q` (nama/email), `page`, `pageSize`. Daftar berpaginasi berisi bentuk B1.

**B6** — `name*`, `email*`, `role*` (`STAFF`|`APPROVER`|`CREDIT_ADMIN`|`ADMIN`), `branchesId` (wajib untuk STAFF, APPROVER, CREDIT_ADMIN → 400 field `branchesId`), `phone`, `password`.
Dengan `password` (8–100 karakter) akun langsung aktif dan bisa login: ini cara yang dipakai web
sekarang (admin menetapkan kata sandi awal, staf menggantinya lewat `PATCH /users/me/password`).
Tanpa `password` → `invitationStatus: "PENDING"` dan belum bisa login (email undangan belum ada, lihat §11).

**B7** — `role` (nilai sama dengan B6), `branchesId` (minimal satu; petugas cabang tetap wajib punya cabang). **B4** `role` juga menerima nilai baru. **B5** — `isActive*`. Keduanya dicatat di audit log
dan menonaktifkan akun mencabut semua sesinya.

### D. Cabang

**D1** — query `city`, `q`, `includeInactive` (berlaku hanya dengan token ADMIN), `pageSize`, dan titik asal
jarak: `propertiesId` (lokasi rumah) **atau** `latitude` + `longitude`. Contoh item:
`{ "branchesId": 1, "name": "KC Bekasi (dummy)", "address": "…", "city": "Bekasi", "estimatedProcessingDays": 7, "isActive": true, "latitude": -6.2486, "longitude": 106.9919 }`.

Dengan titik asal, setiap item juga membawa `distanceKm` (jarak garis lurus, 1 desimal, **bukan** jarak
tempuh jalan) dan daftar diurutkan dari yang terdekat. Cabang tanpa koordinat ada di akhir dengan
`distanceKm: null`; properti tanpa koordinat membuat semua `distanceKm` `null` (urut nama).
Contoh: `GET /branches?propertiesId=247` → `[{ "name": "KC Bekasi (dummy)", …, "distanceKm": 1.8 }, …]`.

**D2** — `name*`, `address*`, `city*`, `estimatedProcessingDays` (1–90), `isActive`, `latitude` + `longitude`
(dikirim bersama). **D3** — field yang sama, semua opsional; `latitude: null, longitude: null` mengosongkan.

### E. Developer

**E1** publik: `[{ "developersId", "name", "description", "logoUrl", "propertyCount" }]` tanpa `meta`.
STAFF/ADMIN: data lengkap (`contactPerson`, `phone`, `email`, `address`, `pksValidUntil`, `isActive`, …) + `meta`.

**E2** — `name*` (unik), `contactPerson*`, `phone*`, `email*`, `address*`, `pksValidUntil` (`YYYY-MM-DD`),
`description` (10–2000 karakter).
**E3** — sama, opsional, ditambah `isActive`; `pksValidUntil: null` dan `description: null` mengosongkan. 409 DUPLICATE bila nama sudah ada.

**E4** — multipart `file*` (JPG/PNG, sisi terpendek ≥ 64 px). Mengganti logo lama; respons = data developer.
**E5** — hapus logo, 204. **E6** — berkas logo, publik, untuk `<img>`; 404 bila belum ada logo.
`logoUrl` relatif terhadap host gateway, `null` bila belum ada. Pakai apa adanya: `?v=` berubah tiap logo diganti.

### F. Properti

**F1** query:

| Query | Isi |
|---|---|
| `q` | nama / area / kota |
| `city`, `province`, `type` (`RUMAH`/`RUKO`) | filter; boleh beberapa nilai dipisah koma, mis. `city=Bekasi,Bogor&type=RUMAH,RUKO` (OR di dalam satu filter, AND antar filter; maks. 20 nilai) |
| `developersId` | filter |
| `minPrice`, `maxPrice`, `minBedrooms` | rentang |
| `sort` | `price`, `-price`, `newest` |
| `status` | default `AVAILABLE`; `ALL`/`SOLD`/`INACTIVE` hanya untuk ADMIN |

Contoh item F1:

```json
{ "propertiesId": 247, "name": "SIM Bukit Cemara Tipe 60", "price": 890000000,
  "city": "Depok", "area": "Cibubur", "province": "Jawa Barat",
  "bedrooms": 3, "bathrooms": 2, "landArea": 110, "buildingArea": 60, "type": "RUMAH",
  "status": "AVAILABLE", "unitQuota": 8, "unitsRemaining": 6, "latitude": -6.39, "longitude": 106.82,
  "maps": { "latitude": -6.39, "longitude": 106.82,
    "googleMapsUrl": "https://www.google.com/maps/search/?api=1&query=-6.39%2C106.82",
    "directionsUrl": "https://www.google.com/maps/dir/?api=1&destination=-6.39%2C106.82" },
  "developersId": 62, "developerName": "SIM PT Bumi Permata Indah",
  "monthlyInstallmentFrom": 5631290, "primaryImageUrl": "/api/v1/properties/247/images/12/file",
  "createdAt": "…", "updatedAt": null }
```

`monthlyInstallmentFrom` dihitung dari asumsi pratinjau G4 (`previewAssumption`: DP, tenor, produk bunga);
`null` bila produk bunga pratinjau nonaktif atau `effectiveDate`-nya belum tiba.

`unitQuota` = jumlah unit yang dijual (`null` = tanpa batas). `unitsRemaining` = `unitQuota` − jumlah pengajuan
APPROVED untuk properti itu, tidak pernah negatif (`null` bila tanpa kuota). `latitude`/`longitude` = lokasi
properti (WGS84), `null` bila belum diisi.

`maps` (F1 dan F2) = data peta siap pakai: titik marker, `googleMapsUrl` (buka lokasi), `directionsUrl` (rute dari
posisi pengguna). Tanpa API key. `null` bila koordinat belum diisi: sembunyikan petanya. Admin mengisi titik lewat F4/F5.

Properti milik developer nonaktif (`E3 isActive: false`) tidak muncul di F1/F10 dan 404 di F2 untuk publik
dan NASABAH; STAFF/ADMIN tetap melihatnya.

**F2** — bentuk F1 + `description`, `address`, informasi properti, `facilities[]`,
`developer{developersId, name, description, logoUrl, propertyCount}`, `images[]`.
Untuk STAFF/ADMIN `developer` juga berisi `phone` dan `email`.

Informasi properti dan fasilitas (semua boleh `null` untuk properti lama; label tampilan dibentuk FE):

| Label di layar | Field | Contoh nilai → tampilan |
|---|---|---|
| Cluster/Tower | `clusterTower` | `"KOMERSIL"` |
| Blok/Lantai | `blockFloor` | `"AA"` |
| Alamat | `address` | `"Jl. Anak Air"` |
| Jenis Properti | `type` | `"RUMAH"` → Rumah, `"RUKO"` → Ruko |
| Daya Listrik | `electricityWatt` | `1300` → 1.300 Watt |
| Jalur PDAM | `hasPdamLine` | `true` → Ada, `false` → Tidak Ada |
| Jalur Telepon | `hasPhoneLine` | `true` → Ada, `false` → Tidak Ada |
| Sertifikat Unit | `certificateType` | `"SHM"`, `"SHGB"`, `"SHMSRS"` |
| Status Properti | `subsidyStatus` | `"SUBSIDI"` → Subsidi, `"NON_SUBSIDI"` → Non Subsidi |
| Fasilitas | `facilities` | `["Jalur Listrik", "Jalur PDAM", "Ruang Keluarga"]` (urut tampil) |

`subsidyStatus` berbeda dari `status` (ketersediaan: AVAILABLE/SOLD/INACTIVE).
Field ini hanya ada di F2 (dan respons F4/F5/F6), tidak di daftar F1.
Properti INACTIVE atau milik developer nonaktif → 404 untuk publik dan NASABAH, terbaca oleh STAFF/ADMIN
(`developer.isActive` ikut untuk STAFF/ADMIN).

**F3** — `[{ "propertyImagesId", "imageUrl", "isPrimary", "displayOrder" }]`. `imageUrl` relatif terhadap host gateway.

**F10** — `[{ "city", "province", "propertyCount" }]`, kota dengan properti AVAILABLE dari developer aktif.

**F4** — `name*`, `developersId*`, `price*`, `city*`, `province*`, `address*`, `bedrooms*`, `bathrooms*`,
`landArea*`, `buildingArea*`, `type*`, `area`, `description`, `status`, `clusterTower`, `blockFloor`,
`electricityWatt`, `hasPdamLine`, `hasPhoneLine`, `certificateType`, `subsidyStatus`, `facilities`
(array nama, maks. 30, tanpa duplikat), `unitQuota` (≥ 1, `null`/tidak dikirim = tanpa batas),
`latitude` + `longitude` (dikirim bersama). **F5** — sama, opsional; `facilities` yang dikirim mengganti
seluruh daftar (`[]` mengosongkan), tidak dikirim berarti tidak berubah.
Di F5, `null` **mengosongkan** field opsional: `area`, `description`, `clusterTower`, `blockFloor`,
`electricityWatt`, `hasPdamLine`, `hasPhoneLine`, `certificateType`, `subsidyStatus`, `unitQuota`,
`latitude`/`longitude` (keduanya `null`). `null` untuk field wajib (`name`, `price`, …) → 400.
**F6** — `status*`; SOLD ditolak 422 bila masih ada pengajuan yang **belum diputus** (SUBMITTED sampai
PENDING_APPROVAL; pengajuan yang sudah disetujui tidak dihitung, jadi "setujui lalu tandai terjual" tetap bisa).
INACTIVE ditolak 422 bila masih ada pengajuan **aktif** (semua selain COMPLETED dan REJECTED, termasuk yang menunggu akad).
Properti berkuota otomatis menjadi SOLD saat pemutus menyetujui unit terakhirnya (L3, tercatat di audit). Aturan yang sama berlaku untuk
`status` di F5. Semua tercatat di audit log.

**F7** — multipart, field berkas `file` (JPG/PNG ≤ 5 MB), `displayOrder`, `isPrimary`.
Foto pertama otomatis utama. **F9** — bila foto utama dihapus, foto berikutnya jadi utama.

### G. Bunga dan parameter simulasi

**G1** — produk aktif yang `effectiveDate`-nya sudah tiba (tanggal WIB hari ini atau sebelumnya), tanpa
paginasi; `includeInactive=true` (hanya ADMIN) menampilkan semua, termasuk yang nonaktif dan terjadwal.
Produk terjadwal juga ditolak 422 di H1–H3 dan I1 ("baru berlaku mulai …"). Item:
`{ "ratesId", "rateName", "interestRate", "fixedPeriodMonths", "minTenorMonths", "maxTenorMonths", "isActive", "effectiveDate", "createdAt", "updatedAt" }`.

**G2** — `rateName*`, `interestRate*` (0–100), `minTenorMonths*`, `maxTenorMonths*` (12–360),
`fixedPeriodMonths`, `isActive`, `effectiveDate` (`YYYY-MM-DD`; tidak dikirim = tanggal WIB hari ini, jadi produk
langsung tampil di G1; tanggal besok atau sesudahnya = terjadwal, belum tampil). **G3** — sama, opsional. Perubahan tercatat di audit log.

**G4** — satu-satunya sumber aturan simulasi dan pengajuan:

```json
{ "data": {
  "dsrLimitPercent": 40, "dpMinPercent": 10, "dpMaxPercent": 90,
  "tenorMinMonths": 12, "tenorMaxMonths": 360, "minAgeYears": 21, "maxFileSizeBytes": 5242880,
  "previewAssumption": { "dpPercent": 20, "tenorMonths": 240, "ratesId": 3 },
  "updatedAt": "2026-12-09T09:48:54.354Z"
} }
```

**G5** — field G4 (opsional) + `reason`. Tercatat di audit log. Backend memuat ulang paling lambat 30 detik.

### H. Simulasi

**H1** — `ratesId*`, `dpPercentage*`, `tenorMonths*`, `propertiesId` **atau** `propertyPrice`,
`monthlyIncome`, `existingInstallment`.

```json
{ "data": { "propertyPrice": 625000000, "tenorMonths": 240, "interestRate": 7.25,
  "dpAmount": 125000000, "loanAmount": 500000000, "monthlyInstallment": 3951880,
  "totalPayment": 948451200, "totalInterest": 448451200,
  "dsrPercent": 15.8, "dsrLimitPercent": 40, "withinLimit": true } }
```

**H2** — `monthlyIncome*`, `tenorMonths*`, `ratesId*`, `dpPercentage*`, `existingInstallment`.

```json
{ "data": { "maxMonthlyInstallment": 8000000, "maxLoanAmount": 1012176502,
  "maxPropertyPrice": 1265220627, "currentDsr": 8, "dsrLimit": 40, "eligible": true,
  "tenorMonths": 240, "interestRate": 7.25 } }
```

**H3** — `simulationType*` (`INSTALLMENT`/`AFFORDABILITY`) + field H1/H2. Respons berisi `simulationsId`.

### I. Pengajuan

**I1** body:

| Field | Isi |
|---|---|
| `propertiesId*`, `ratesId*`, `branchesId*` | properti AVAILABLE, produk aktif, cabang aktif |
| `tenorMonths*`, `dpPercentage*`, `dpSource*` | dalam batas G4 |
| `monthlyIncome*`, `existingInstallment` | rupiah |
| `birthDate*` | `YYYY-MM-DD`, usia ≥ `minAgeYears` |
| `maritalStatus*`, `address*` (≥ 10 karakter) | |
| `employmentStatus*`, `companyName*`, `position`, `employmentDurationMonths*` | |
| `statementsAccepted*` | harus `true` |
| `previousApplicationsId`, `reuseDocumentIds` | ajukan ulang; dokumen KTP/NPWP boleh dipakai ulang |
| `confirmationId` | dari I0 yang sudah `APPROVED`; wajib bila server diset `REQUIRE_APPLICATION_CONFIRMATION=true` |

Urutan pemeriksaan: 403 CONSENT_REQUIRED → 409 ACTIVE_APPLICATION_EXISTS (`details.applicationsId`)
→ 422 BUSINESS_RULE_VIOLATED / UNIT_QUOTA_EXHAUSTED (properti berkuota yang `unitsRemaining`-nya 0)
→ 422 CONFIRMATION_REQUIRED / CONFIRMATION_NOT_APPROVED. DSR di atas batas **tidak** menolak pengajuan; tier risiko menjadi HIGH dan STAFF yang memutuskan.

Respons 201: `applicationsId`, `applicationNumber`, `status`, `loanAmount`, `monthlyInstallment`,
`submittedAt`, `reusedDocuments`, dan `preliminaryReview`.

**Ulasan awal (`preliminaryReview`).** Penilaian dari data form yang baru dikirim, supaya nasabah langsung
mendapat gambaran sebelum petugas memeriksa dokumen. Dihitung dengan aturan yang sama dengan skor resmi
(K2), jadi `estimatedRiskTier` sama dengan tier resmi selama data form tidak berubah. Ulasan ini tidak
disimpan dan tidak memengaruhi keputusan; skor resmi tetap dihitung setelah semua dokumen wajib
terverifikasi. Juga ada di I3 (`preliminaryReview`), dihitung ulang dari data pengajuan dengan usia pada
tanggal pengajuan dan batas DSR yang berlaku saat dibaca.

```json
{ "preliminaryReview": {
    "estimatedRiskTier": "MEDIUM",
    "summary": "Profil pengajuanmu cukup baik. Ada beberapa hal yang bisa memperkuat pengajuan.",
    "dsr": { "ratio": 32.5, "limit": 40, "withinLimit": true, "monthlyInstallment": 6500000,
             "existingInstallment": 1625000, "maxMonthlyInstallment": 8375000 },
    "factors": [
      { "factor": "DSR", "level": "FAIR", "message": "Total cicilan 32.5% dari penghasilan, mendekati batas 40%." },
      { "factor": "EMPLOYMENT", "level": "GOOD", "message": "Karyawan tetap: penghasilan dinilai paling stabil." },
      { "factor": "DOWN_PAYMENT", "level": "FAIR", "message": "DP 20%. DP 30% atau lebih memperkuat pengajuan." },
      { "factor": "EMPLOYMENT_DURATION", "level": "GOOD", "message": "Masa kerja 48 bulan sudah memenuhi." },
      { "factor": "AGE", "level": "GOOD", "message": "Usia 31 tahun berada di rentang ideal." } ],
    "suggestions": [],
    "ruleVersion": "v1.0",
    "disclaimer": "Perkiraan dari data form yang kamu isi, belum diverifikasi petugas. Hasil akhir ditentukan setelah dokumen diperiksa." } }
```

| Field | Isi |
|---|---|
| `estimatedRiskTier` | `LOW` / `MEDIUM` / `HIGH`; DSR di atas batas selalu `HIGH` |
| `dsr.maxMonthlyInstallment` | cicilan KPR maksimum agar DSR tetap di bawah batas (0 bila cicilan lain sudah melewati batas) |
| `factors[].factor` | `DSR`, `EMPLOYMENT`, `DOWN_PAYMENT`, `EMPLOYMENT_DURATION`, `AGE` (urutan tetap) |
| `factors[].level` | `GOOD` poin penuh, `FAIR` sebagian, `POOR` kurang dari separuh atau DSR melewati batas |
| `suggestions` | saran tindakan (DSR melewati batas, DP rendah); bisa kosong |
| `estimatedScore`, `breakdown` | **hanya STAFF/ADMIN** di I3: skor perkiraan dan poin per komponen (bentuk sama dengan K2) |

Teks `summary`, `message`, `suggestions`, dan `disclaimer` siap ditampilkan apa adanya. `preliminaryReview`
bernilai `null` bila data pengajuan lama tidak lengkap.

**I2** query: `status` (CSV), `city`, `branchesId`, `appUsersId`, `from`, `to`, `q` (nomor/nama),
`sort` (`submittedAt`, `-submittedAt`, `decidedAt`, `-decidedAt`, `submittedForApprovalAt`, `-submittedForApprovalAt`,
`akadScheduledAt`, `-akadScheduledAt`), `page`, `pageSize`.

- NASABAH hanya melihat miliknya; `PENDING_APPROVAL` dikirim sebagai `UNDER_REVIEW`, dan filter `status=UNDER_REVIEW`
  ikut mencakup pengajuan yang sedang di pemutus (`status=PENDING_APPROVAL` → daftar kosong).
- Petugas cabang hanya cabangnya. Antrean: pemutus `?status=PENDING_APPROVAL&sort=submittedForApprovalAt`,
  Administrasi Kredit `?status=APPROVED` / `AKAD_SCHEDULED` / `COMPLETED` (mis. `sort=akadScheduledAt`).
- Semua role menerima `akadScheduledAt` (jadwal ACTIVE, `null` bila belum ada) dan `revisionDueDate`
  (`YYYY-MM-DD`, tenggat perbaikan dokumen; `null` di luar DOCUMENT_REVISION).
- Petugas dan ADMIN juga menerima `riskTier`, `approverRevisionCount` (berapa kali dikembalikan pemutus),
  `submittedForApprovalAt`, `decidedByRole` (`STAFF` = disetujui lewat alur lama, `APPROVER`; hanya bila sudah diputus),
  `propertyUnavailable` (rumah tidak lagi tersedia untuk pengajuan ini).

```json
{ "applicationsId": 21, "applicationNumber": "KPR-00007", "status": "UNDER_REVIEW",
  "submittedAt": "2026-12-02T06:55:08.834Z", "decidedAt": null, "loanAmount": 500000000,
  "tenorMonths": 180, "monthlyInstallment": 4564314, "applicantName": "SIM Andi Pratama",
  "propertyName": "…", "propertyArea": "…", "city": "Depok", "branchName": "KC Bekasi (dummy)",
  "hasRequestedDocs": false, "akadScheduledAt": null, "revisionDueDate": null,
  "riskTier": "LOW", "approverRevisionCount": 0, "submittedForApprovalAt": null,
  "decidedByRole": null, "propertyUnavailable": false }
```

**I3** — objek gabungan: `application`, `property`, `rate`, `branch`, `applicant`, `documents`, `score`,
`decision`, `requestedDocs`, `revisionDueDate`, `simulations`, `preliminaryReview` (lihat I1). `property` berisi `propertiesId`, `name`, `city`,
`area`, `province`, `price`, `unitQuota`, `unitsRemaining`, `latitude`, `longitude` (nilai saat ini). STAFF dan APPROVER juga
menerima `applicant.identity` (hasil baca KTP/NPWP, NIK tersamar).

`decision` ditentukan **per status** dan sama untuk semua role (catatan internal tidak pernah ada di sini):

| Status | `decision` |
|---|---|
| APPROVED, AKAD_SCHEDULED, COMPLETED | `action: "APPROVE"`, `approvedAmount`, `monthlyInstallment`, `decidedAt`, `decidedByName`; `officerNote: null` |
| REJECTED | `action: "REJECT"`, `officerNote` (alasan untuk nasabah), `suggestions` |
| DOCUMENT_REVISION | permintaan perbaikan terakhir dari analis: `officerNote`, `requestedDocs`, `dueDate` |
| lainnya (termasuk PENDING_APPROVAL dan UNDER_REVIEW setelah dikembalikan pemutus) | `null` |

**`internal`** — hanya untuk petugas dan ADMIN; nasabah tidak pernah menerimanya:

```json
"internal": {
  "recommendation": { "text": "Dokumen lengkap, DSR aman.", "at": "…", "byName": "SIM Hendra Wijaya" },
  "approverNote": { "text": "Cek ulang slip gaji bulan terakhir.", "at": "…", "byName": "SIM Ratna Kusuma", "action": "REQUEST_REVISION" },
  "approverRevisionCount": 1,
  "submittedForApprovalAt": "…",
  "decidedBy": { "name": "SIM Ratna Kusuma", "role": "APPROVER", "at": "…" },
  "propertyUnavailable": false }
```

Untuk nasabah, `application.status` `PENDING_APPROVAL` dikirim sebagai `UNDER_REVIEW` dan `approverRevisionCount`
tidak dikirim. Aturan yang sama berlaku di I6 (prediksi).

**I4** — `channel*` (`WONDR_PUSH`/`WONDR_PIN`), `wondrConfirmationToken` (untuk PIN; PIN tidak pernah dikirim ke BHAP).
**I5** — status konfirmasi. Keduanya mengembalikan:

```json
{ "data": { "confirmationId": "cf-21-1796867165604", "status": "PENDING",
  "expiresAt": "2026-12-10T02:09:20.560Z", "decidedAt": null } }
```

Aturannya (semua status disimpan di database):

- `WONDR_PUSH` → `PENDING`, kedaluwarsa 120 detik (`EXPIRED`).
- `WONDR_PIN` + `wondrConfirmationToken` → langsung `APPROVED`, dan semua `PENDING` untuk pengajuan
  yang sama ikut `APPROVED`. Inilah cara web (polling I5) menerima hasil konfirmasi dari aplikasi.
- 409 INVALID_STATE_TRANSITION bila pengajuan sudah final.

**I0 — konfirmasi wondr sebelum pengajuan dibuat.** Body sama dengan I4, tanpa id pengajuan:
`POST /confirmations { "channel": "WONDR_PIN", "wondrConfirmationToken": "…" }`. Respons (I0 dan I0b
`GET /confirmations/{confirmationId}`):

```json
{ "data": { "confirmationId": "cf-3f0c2a8e-6a51-4a0e-9a57-0d7e8f1b2c3d", "status": "APPROVED",
  "channel": "WONDR_PIN", "applicationsId": null,
  "expiresAt": "2026-12-15T02:09:20.560Z", "decidedAt": "2026-12-15T02:07:20.560Z" } }
```

Alur: (1) I0 → `PENDING` (push) atau langsung `APPROVED` (PIN + token); PIN juga menyetujui push milik
nasabah yang masih menunggu, jadi web cukup polling I0b. (2) I1 dengan `confirmationId`. Konfirmasi
dipakai sekali; setelah itu `applicationsId` terisi dan konfirmasi itu juga terbaca lewat I5.

Aturan pakai di I1 (422 `CONFIRMATION_NOT_APPROVED`, `details.status`):

| `details.status` | Arti |
|---|---|
| `NOT_FOUND` | id tidak ada atau milik nasabah lain |
| `PENDING` | belum disetujui |
| `EXPIRED` | push lewat 120 detik, atau sudah `APPROVED` tapi lebih dari 10 menit lalu |
| `DECLINED` | ditolak di wondr |
| `USED` | sudah dipakai pengajuan lain |

409 ACTIVE_APPLICATION_EXISTS di I0 bila nasabah masih punya pengajuan aktif.
I4/I5 tetap ada untuk konfirmasi atas pengajuan yang sudah dibuat.

**I6 — ringkasan dan prediksi peluang disetujui.** `GET /applications/{id}/prediction`, query opsional
`narrative=true`. Dipanggil aplikasi nasabah setelah I1 berhasil (dan kapan pun detail pengajuan dibuka).
Tidak menulis apa pun dan bukan keputusan: keputusan tetap milik STAFF (L1).

Dasar prediksi, semuanya dari parameter penilaian yang sudah ada:

1. **Tier risiko** dari aturan skor: skor resmi (K2) bila sudah ada (`basis: OFFICIAL_SCORE`), selain itu
   perkiraan dari data form (`basis: FORM_DATA`, sama dengan `preliminaryReview`).

   | Tier | `outcome` | `label` |
   |---|---|---|
   | LOW | `LIKELY_APPROVED` | Berpeluang besar disetujui |
   | MEDIUM | `NEEDS_CONSIDERATION` | Perlu pertimbangan petugas |
   | HIGH (termasuk DSR di atas batas) | `UNLIKELY_APPROVED` | Berpeluang kecil disetujui |
   | — (sudah diputuskan) | `APPROVED` / `REJECTED` | hasil sebenarnya, `decided: true` |

2. **Riwayat keputusan**: persentase pengajuan dengan tier yang sama yang disetujui petugas (skor terakhir
   tiap pengajuan, data UJI tidak dihitung). `approvalRatePercent` bernilai `null` bila sampelnya kurang dari
   `minSampleSize` (10).

```json
{ "data": {
    "applicationsId": 104, "applicationNumber": "KPR-00104", "status": "SUBMITTED",
    "prediction": {
      "outcome": "LIKELY_APPROVED", "label": "Berpeluang besar disetujui", "decided": false,
      "basis": "FORM_DATA", "estimatedRiskTier": "LOW",
      "history": { "riskTier": "LOW", "sampleSize": 12, "approvalRatePercent": 91.7, "minSampleSize": 10 },
      "summary": "Berpeluang besar disetujui. Profil pengajuanmu terlihat kuat berdasarkan data yang kamu isi. Dari 12 pengajuan dengan profil risiko serupa yang sudah diputuskan, 91,7% disetujui. Pengajuan sudah diterima. Unggah dokumen wajib supaya bisa segera diperiksa.",
      "strengths": ["Total cicilan 18.8% dari penghasilan, aman di bawah batas 40%.", "…"],
      "concerns": ["DP 20%. DP 30% atau lebih memperkuat pengajuan."],
      "improvementTips": [],
      "disclaimer": "Prediksi ini dihitung dari parameter penilaian dan riwayat keputusan, bukan keputusan resmi. …" },
    "review": { "estimatedRiskTier": "LOW", "dsr": { "ratio": 18.8, "limit": 40, "…": "…" }, "factors": ["…"] },
    "officialScore": null,
    "narrative": "Kabar baik, pengajuanmu …" } }
```

| Field | Isi |
|---|---|
| `prediction.summary` | ringkasan siap tampil: hasil prediksi, penilaian umum, riwayat (bila sampel cukup), dan langkah sesuai status |
| `prediction.strengths` / `concerns` | penjelasan faktor yang sudah baik / perlu perhatian (dari `review.factors`) |
| `prediction.improvementTips` | saran; bila DSR melewati batas ditambah saran DP/harga rumah (sama dengan saran penolakan §7.6) |
| `review` | ulasan awal (bentuk sama dengan `preliminaryReview` di I1) |
| `officialScore` | `null` sampai skor resmi ada. Nasabah: `{ riskTier, breakdown: { dsrRatio } }`; STAFF/ADMIN: bentuk K2 |
| `narrative` | hanya dengan `narrative=true`: ringkasan bahasa natural dari AI (Gemini) untuk nasabah, tanpa angka skor dan tanpa janji hasil. `null` bila tidak diminta, AI tidak dikonfigurasi, atau pemanggilan AI gagal |

Nasabah tidak pernah menerima angka skor di I6; STAFF/ADMIN juga menerima `review.estimatedScore`,
`review.breakdown`, dan `officialScore.score`. Bukan pemilik → 404. Data pengajuan lama yang tidak lengkap
→ 422 BUSINESS_RULE_VIOLATED.

### J. Dokumen

**J0 — OCR saat unggah.** Dipanggil saat nasabah memilih berkas di form, sebelum form dikirim, untuk
mengisi form dari hasil baca dokumen. Tidak terikat ke pengajuan. **Berkas tidak disimpan**: hanya
diproses di memori selama request, tidak ditulis ke storage, database, atau profil pemohon. Berkas
resminya tetap diunggah lewat J1 setelah pengajuan dibuat.

Multipart: `docType*` (`KTP`/`NPWP`/`SLIP_GAJI`) dan `file*` (PDF/JPG/PNG, batas ukuran sama dengan J1).

```json
{
  "data": {
    "docType": "KTP",
    "readable": true,
    "detectedType": "KTP",
    "matchesDocType": true,
    "fields": { "nik": "3171234567890001", "name": "NASABAH POSTMAN", "birthDate": "1995-03-12", "...": "..." },
    "confidence": "high",
    "warnings": [],
    "fileStored": false
  }
}
```

- `fields` per jenis: KTP `nik, name, placeOfBirth, birthDate, gender, bloodType, address, rtRw, village,
  district, religion, maritalStatus, occupation, nationality, validUntil`; NPWP `npwp, name`;
  SLIP_GAJI `isLikelyPayslip, name, grossIncome, monthlyIncome`. Tidak terbaca → `null`.
- `detectedType` = jenis yang dikenali AI: `KTP`, `NPWP`, `SLIP_GAJI`, `REKENING_KORAN`, `OTHER`, `UNREADABLE`, atau `null`.
- `matchesDocType: false` = file bukan jenis yang dipilih: minta nasabah memilih ulang, jangan isi form. `null` = tidak bisa dinilai.
- `readable: false` bila tidak ada field yang terbaca atau `matchesDocType: false`.
- Hasil baca AI bisa keliru: tampilkan sebagai isian yang bisa diubah nasabah, jangan dikunci.
- NIK dikirim utuh karena berasal dari berkas yang baru dikirim nasabah sendiri; tidak disimpan dan tidak ditulis ke log.
- Gagal: 400 VALIDATION_FAILED (`docType` lain, termasuk REKENING_KORAN, atau berkas kosong), 413 FILE_TOO_LARGE,
  415 FILE_TYPE_UNSUPPORTED, 422 FILE_CONTENT_INVALID (`CORRUPTED`, `IMAGE_TOO_SMALL`), 403 ROLE_FORBIDDEN (bukan NASABAH),
  503 AI_UNAVAILABLE.

**J1** — multipart: `docType*` (`KTP`/`NPWP`/`SLIP_GAJI`/`REKENING_KORAN`) dan `file*`
(PDF/JPG/PNG ≤ 5 MB). Hanya di status SUBMITTED, DOCUMENT_VERIFICATION, DOCUMENT_REVISION.
Unggah ulang jenis yang sama → versi lama `SUPERSEDED`. Unggahan pertama memindah SUBMITTED → DOCUMENT_VERIFICATION.

Validasi isi, 422 FILE_CONTENT_INVALID. Tampilkan `message` di field unggahan; `details.reason`:

| `reason` | Arti | Diperiksa di |
|---|---|---|
| `CORRUPTED` | file terpotong atau rusak | J0, J1, F7, E4 |
| `IMAGE_TOO_SMALL` | sisi terpendek di bawah `details.minImageSide` (dokumen dan foto 300 px, logo 64 px) | J0, J1, F7, E4 |
| `UNREADABLE` | AI: isi tidak terbaca | J1 |
| `DOCUMENT_MISMATCH` | AI: bukan jenis yang dipilih; `details.docType` dan `details.detectedType` | J1 |

Pemeriksaan AI menambah sekitar 2–5 detik (paling lama 15), jadi tampilkan indikator proses. Bila AI ragu, gagal, atau
dimatikan (`DOCUMENT_CONTENT_CHECK=false`), file tetap diterima dan diperiksa petugas di J4.

**J2** item:

```json
{ "documentsId": 22, "applicationsId": 21, "docType": "KTP", "verificationStatus": "VERIFIED",
  "mimeType": "image/png", "fileSize": 218320, "fileName": "…png",
  "uploadedAt": "2026-12-02T07:09:42.270Z", "rejectionReason": null,
  "verifiedAt": "2026-12-02T08:49:59.783Z", "verifiedByName": "SIM Hendra Wijaya", "isLatest": true,
  "revisionRequested": false, "revisionReason": null }
```

`revisionRequested` = petugas meminta versi baru dokumen ini (REQUEST_REVISION di L1 atau REJECTED di J4) dan
nasabah belum mengunggah ulang; `revisionReason` alasannya. Hanya versi terbaru yang bisa `true`.
`verificationStatus` **tidak** ikut berubah: dokumen yang diminta lewat L1 bisa tetap `VERIFIED`, jadi tampilkan
"Perlu diunggah ulang" dari `revisionRequested`, bukan dari status. Field yang sama ada di `documents` I3.

**J3** — berkas asli (bukan JSON).

**J4** — `verificationStatus*` (`VERIFIED`/`REJECTED`), `rejectionReason` (wajib bila REJECTED, ≥ 5 karakter).
Hanya di DOCUMENT_VERIFICATION dan hanya versi terbaru.
- REJECTED → pengajuan ke DOCUMENT_REVISION, dokumen masuk `requestedDocs`, tenggat = hari ini (WIB) + 7.
- Keempat dokumen VERIFIED → CREDIT_SCORING, skor dihitung otomatis, lalu UNDER_REVIEW.

**J5** — tanpa body. Hanya di DOCUMENT_REVISION setelah semua dokumen yang diminta diunggah ulang;
kembali ke DOCUMENT_VERIFICATION. 409 DOCUMENTS_INCOMPLETE bila belum.

### K–L. Skor dan keputusan

**K2**:

```json
{ "data": { "scoresId": 22, "score": 70.24, "riskTier": "MEDIUM", "ruleVersion": "v1.0",
  "calculatedAt": "2026-12-02T08:54:00.619Z",
  "breakdown": { "dsr": 15.24, "dsrRatio": 30.43, "employment": 20, "dp": 10, "tenure": 15, "age": 10,
                 "dsrLimitPercent": 35, "overDsrLimit": false },
  "dsrLimit": 35 } }
```

`dsrLimit` adalah batas DSR yang berlaku saat skor dihitung. **K1** menghitung ulang (201, bentuk sama).

**L1 — rekomendasi analis.** STAFF saja, pengajuan cabangnya. Status asal dan hasilnya:

| Aksi | Status asal | Hasil |
|---|---|---|
| `APPROVE` | UNDER_REVIEW | **PENDING_APPROVAL** (menunggu pemutus); `decidedAt` tetap `null`, tanpa plafon, tanpa cek kuota |
| `REQUEST_REVISION` | UNDER_REVIEW | DOCUMENT_REVISION (nasabah unggah ulang) |
| `REJECT` | SUBMITTED, DOCUMENT_VERIFICATION, DOCUMENT_REVISION, UNDER_REVIEW | REJECTED |

Selain itu → 409 INVALID_STATE_TRANSITION (CREDIT_SCORING hanya status sistem sesaat; PENDING_APPROVAL sudah
di tangan pemutus). REJECT dari DOCUMENT_REVISION menutup permintaan revisi yang masih terbuka. Perpindahan ke
PENDING_APPROVAL tidak memberi tahu nasabah.

| Field | Isi |
|---|---|
| `action*` | `APPROVE`, `REJECT`, `REQUEST_REVISION` |
| `notes*` | wajib untuk **semua** aksi, 5–1000 karakter. Untuk APPROVE: "Tulis catatan rekomendasi untuk pemutus, minimal 5 karakter." |
| `requestedDocs` | wajib untuk REQUEST_REVISION: `[{ "docType", "reason" }]`, maks 4 |
| `dueDate` | tenggat perbaikan `YYYY-MM-DD` (default hari ini WIB + 7) |
| `suggestions` | saran untuk nasabah (REJECT), maks 10 |

`approvedAmount` dari klien lama diabaikan.

**L3 — keputusan pemutus.** `POST /applications/{id}/approval`, APPROVER saja, pengajuan cabangnya,
hanya saat **PENDING_APPROVAL**.

| Aksi | Hasil | `notes` |
|---|---|---|
| `APPROVE` | APPROVED, `decidedAt` diisi. Plafon = pinjaman yang diajukan (`approvedAmount` = `loanAmount`). Kuota unit dikunci; unit terakhir → properti SOLD | opsional, maks 1000; **wajib ≥ 5 bila risiko HIGH** |
| `REQUEST_REVISION` | kembali ke **UNDER_REVIEW** (ke analis), `approverRevisionCount` + 1. Nasabah tidak diberi tahu | wajib, 10–1000 ("Tulis apa yang perlu dicek analis, minimal 10 karakter.") |
| `REJECT` | REJECTED, `decidedAt` diisi, saran untuk nasabah dibuat otomatis | wajib, 5–1000 |

Respons: `{ "applicationsId", "status", "decidedAt" }`. Urutan pemeriksaan:

| HTTP | Kode | Kapan |
|---|---|---|
| 403 | ROLE_FORBIDDEN | bukan APPROVER |
| 400 | VALIDATION_FAILED | `action`/`notes` tidak sesuai |
| 404 | NOT_FOUND | tidak ada, atau cabang lain |
| 409 | INVALID_STATE_TRANSITION | bukan PENDING_APPROVAL ("Pengajuan ini tidak sedang menunggu keputusan pemutus."), atau pemutus lain lebih dulu ("Pengajuan ini sudah diputus pemutus lain. Muat ulang halaman.") |
| 403 | SAME_REVIEWER | pemutus adalah analis yang memberi rekomendasi terakhir (dibandingkan per id pengguna) |
| 400 | VALIDATION_FAILED | APPROVE risiko HIGH tanpa catatan (field `notes`) |
| 422 | UNIT_QUOTA_EXHAUSTED | APPROVE saat sisa unit 0 (`details: { propertiesId, unitQuota, unitsRemaining: 0 }`); baris properti dikunci, jadi dua approve untuk unit terakhir tidak sama-sama lolos |

### AK. Akad dan SPK (Administrasi Kredit)

Alur: `APPROVED → AKAD_SCHEDULED` (AK1, SPK v1) → ubah jadwal (AK2 RESCHEDULE, SPK versi berikutnya) →
`COMPLETED` (AK2 COMPLETE). `decidedAt` **tidak berubah** sejak disetujui pemutus.

**Aturan waktu akad** (AK1 dan AK2 RESCHEDULE, semuanya WIB; libur nasional tidak dicek):

- minimal **H+3** dan paling lambat **H+30** dari hari ini, dihitung per tanggal (bukan jam);
- Senin–Jumat;
- pukul 08.00–15.00 (15.00 tepat boleh, 15.00.30 tidak).

Pelanggaran → 400 VALIDATION_FAILED field `scheduledAt`, pesan: "Jadwal akad minimal 3 hari dari hari ini." /
"Jadwal akad paling lambat 30 hari dari hari ini." / "Akad hanya bisa dijadwalkan Senin sampai Jumat." /
"Akad hanya bisa dijadwalkan pukul 08.00 sampai 15.00 WIB."

**AK1** `POST /applications/{id}/akad` — hanya dari APPROVED. Body:

| Field | Aturan |
|---|---|
| `scheduledAt*` | ISO-8601 **dengan zona waktu**, mis. `2026-12-28T10:00:00+07:00` (tanpa zona → 400) |
| `branchesId*` | cabang yang ada dan aktif (boleh berbeda dari cabang pengajuan), selain itu 400 field `branchesId` |
| `notaryName*` | 3–150 karakter |
| `notes*` | 5–1000 karakter, **dibaca nasabah** |

Respons 201, bentuk **AkadDetail** (dipakai juga AK2 dan AK3):

```json
{ "data": {
    "applicationsId": 184,
    "status": "AKAD_SCHEDULED",
    "current": {
      "akadSchedulesId": 1, "scheduledAt": "2026-12-28T03:00:00.000Z",
      "branch": { "branchesId": 1, "name": "KC Bekasi (dummy)", "address": "…", "city": "Bekasi", "latitude": -6.24, "longitude": 106.99 },
      "notaryName": "Notaris Hadi Prasetyo, S.H., M.Kn.", "notes": "Bawa KTP, KK, dan buku nikah asli.",
      "status": "ACTIVE", "createdAt": "…", "reason": null, "createdByName": "SIM Sinta Maharani" },
    "history": [],
    "creditLetter": { "letterNumber": "SPK-2026-00184", "version": 1, "generatedAt": "…" } } }
```

Nasabah mendapat email, push, dan notifikasi in-app berisi waktu dan cabang. Gagal: 404 (cabang lain),
409 INVALID_STATE_TRANSITION (bukan APPROVED / sudah dijadwalkan petugas lain), 400 (aturan waktu, cabang).

**AK2** `PATCH /applications/{id}/akad` — hanya saat AKAD_SCHEDULED dengan jadwal ACTIVE (selain itu 409).

- `{"action":"RESCHEDULE", "scheduledAt", "branchesId", "notaryName", "notes", "reason"}`: semua field AK1 dikirim ulang,
  ditambah `reason*` 5–500. Jadwal lama menjadi RESCHEDULED, jadwal baru ACTIVE, SPK versi berikutnya. Bila
  `scheduledAt` **sama** dengan jadwal berlaku (dibandingkan sebagai waktu), aturan waktu tidak diperiksa, jadi salah
  ketik notaris atau catatan tetap bisa diperbaiki menjelang akad. Nasabah hanya diberi tahu bila waktu atau cabang berubah.
- `{"action":"COMPLETE"}`: boleh mulai tanggal akad (WIB), tidak harus menunggu jamnya. Jadwal menjadi DONE, status
  COMPLETED (final), nasabah diberi tahu. Sebelum tanggal akad → 422 BUSINESS_RULE_VIOLATED
  ("Akad baru bisa ditandai selesai mulai Senin, 28 Desember 2026.").

**AK3** `GET /applications/{id}/akad` — AkadDetail. Belum dijadwalkan → 200 dengan `current: null`, `history: []`,
`creditLetter: null`. `current` = jadwal ACTIVE (atau DONE setelah selesai); `history` = jadwal lama, terbaru dulu.
Untuk **nasabah**: `history` selalu `[]`, `reason` dan `createdByName` selalu `null`, status PENDING_APPROVAL tampil UNDER_REVIEW.

**AK4** `GET /applications/{id}/credit-letter` — isi PDF SPK versi terbaru (bukan JSON): `Content-Type: application/pdf`,
`Content-Disposition: inline; filename="SPK-2026-00184-v2.pdf"`, `Cache-Control: private, no-store`. Pola sama dengan J3
(header `Authorization`). Belum terbit → 404; ADMIN → 403. SPK memuat data tersamar (NIK, email), plafon, cicilan,
jadwal, notaris, siapa yang menyetujui, berlaku 30 hari, dan tanda **"Prototipe, bukan dokumen resmi BNI"**.

### M. Linimasa

**M1** — urut kronologis:
`{ "fromStatus", "toStatus", "changedAt", "changedByName", "actorRole", "notes", "event", "docType" }`.
Baris dengan `event` terisi bukan perpindahan status (misalnya dokumen diunggah ulang, `AKAD_RESCHEDULED`).
`actorRole`: `NASABAH`, `STAFF`, `APPROVER`, `CREDIT_ADMIN`, `ADMIN`, `SYSTEM`.

Untuk **nasabah**: baris `event` dibuang; perpindahan ke PENDING_APPROVAL dan PENDING_APPROVAL → UNDER_REVIEW dibuang;
`fromStatus` PENDING_APPROVAL ditulis UNDER_REVIEW; catatan perpindahan ke APPROVED dikosongkan.

### N. Notifikasi dan perangkat

**N1** — query `unread`, `page`, `pageSize`. Item:
`{ "notificationsId", "type", "title", "body", "applicationsId", "applicationNumber", "createdAt", "readAt" }`.
**N4** — `{ "count": 3 }`. **N2/N3** — 204; notifikasi milik orang lain → 404.

**N5** — `pushToken*`, `platform*` (`android`/`ios`). Respons 201:
`{ "devicesId": 1, "platform": "android", "registeredAt": "…" }`.
Token yang sama didaftarkan ulang memperbarui baris yang sama dan memindahkannya ke pengguna yang login.
Daftarkan ulang setiap kali aplikasi dibuka: hanya token yang didaftarkan dalam 60 hari terakhir yang dikirimi push.

**N6** `DELETE /devices/{pushToken}` (NASABAH) — panggil saat logout; token di-encode dengan `encodeURIComponent`.
Selalu 204, termasuk untuk token yang tidak ada atau milik pengguna lain (tidak ada yang dihapus).

**Push notification** dikirim notification-service lewat Firebase Cloud Messaging setiap status pengajuan
berubah (status yang sama dengan email), ke semua HP nasabah yang terdaftar:

```json
{ "notification": { "title": "Selamat, Pengajuan Disetujui",
                    "body": "KPR-2026-0002 disetujui. Cabang akan mengabarimu jadwal akad kredit." },
  "data": { "type": "APPLICATION_STATUS", "applicationsId": "81",
            "applicationNumber": "KPR-2026-0002", "toStatus": "APPROVED" } }
```

Juga untuk AKAD_SCHEDULED (jadwal dan cabang di teks), jadwal akad diubah (`toStatus` tetap AKAD_SCHEDULED), dan
COMPLETED. Perpindahan internal (ke PENDING_APPROVAL, dikembalikan pemutus) **tidak** mengirim email, push, maupun
notifikasi in-app. Jenis N1 baru: `AKAD_SCHEDULED`, `AKAD_RESCHEDULED`, `COMPLETED`.

Saat notifikasi diketuk, buka detail pengajuan `data.applicationsId`. Semua nilai `data` berupa string (aturan FCM).
Panduan integrasi lengkap untuk aplikasi mobile: [PUSH-NOTIFICATION-MOBILE.md](PUSH-NOTIFICATION-MOBILE.md).

### O. Dashboard

Query O1: `from`, `to` (`YYYY-MM-DD`, berdasarkan tanggal pengajuan), `branchesId`. O2, O3, O4 tanpa filter.
Petugas cabang selalu mendapat angka cabangnya saja (`branchesId` lain diabaikan); ADMIN semua cabang.

**O1**:

```json
{ "data": { "totalApplications": 8, "submitted": 1, "documentVerification": 0, "documentRevision": 1,
  "creditScoring": 1, "underReview": 2, "pendingApproval": 1, "returnedByApprover": 0,
  "approved": 2, "akadScheduled": 1, "completed": 0, "rejected": 1,
  "approvalRate": 66.7, "avgProcessingDays": 3, "totalApprovedLoan": 1072000000,
  "period": { "from": null, "to": null } } }
```

`approved` = APPROVED + AKAD_SCHEDULED + COMPLETED (jadi `akadScheduled` dan `completed` bagian dari `approved`).
`approvalRate` = `round1(approved / (approved + rejected) × 100)`, `null` bila belum ada keputusan.
`returnedByApprover` = pengajuan belum diputus yang pernah dikembalikan pemutus dan sedang tidak di tangan pemutus.

**O2** — per kota: `city`, `totalApplications`, `activeApplications` (termasuk PENDING_APPROVAL), `approved` (kelompok disetujui), `rejected`, `totalApprovedLoan`.
**O3** (ADMIN) — hanya jenis dengan jumlah > 0: `[{ "type": "PROPERTY_NO_PHOTO", "count": 1, "link": "/admin/properti" }]`.
Jenis baru `NO_ACTIVE_APPROVER` dan `NO_ACTIVE_CREDIT_ADMIN` (`link: "/admin/pengguna"`): `count` = jumlah cabang aktif
tanpa akun aktif role itu.
**O4** — per cabang: field O2 + `branchesId`, `branchName`, `activeStaff`.

### P. Audit

**P1** — query `entityType` (CSV: `RATE`, `SIMULATION_PARAMETER`, `PROPERTY`, `USER`), `entityId`, `page`, `pageSize`.
Satu baris per field yang berubah: `entityType`, `entityId`, `field`, `oldValue`, `newValue`, `changedByName`, `changedAt`, `reason`.

### Q. Health

**Q1** — `{ "status": "ok", "version": "1.0.0", "services": { "database": "up" }, "time": "…" }`; 503 bila database mati.

### R. Pengumuman

Disimpan di **Cloud Firestore** (koleksi `announcements`), bukan Oracle. Aplikasi sebaiknya membaca Firestore
langsung supaya pengumuman baru tampil real-time; R1/R2 untuk klien tanpa Firebase SDK dan panel admin.
Panduan aplikasi dan penyiapan Firebase: [PENGUMUMAN-FIRESTORE.md](PENGUMUMAN-FIRESTORE.md).

**R1** — publik: yang `isActive` dan belum lewat `expiresAt`, urut disematkan dulu lalu terbaru. Tanpa `meta`.
Token ADMIN + `includeInactive=true` menampilkan semua.

```json
{ "data": [ { "announcementId": "Q8m2s7Lx0fK3pZ1aBcDe", "title": "Libur Natal",
  "body": "Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.", "category": "INFO",
  "isPinned": true, "publishedAt": "2026-12-22T03:00:00.000Z", "expiresAt": null } ] }
```

Dengan token ADMIN, item juga memuat `isActive`, `createdAt`, `updatedAt`.
**R2** — satu item; yang nonaktif atau kedaluwarsa → 404, kecuali dengan token ADMIN.

**R3** — `title*` (3–120), `body*` (10–2000), `category` (`INFO` default, `PROMO`, `MAINTENANCE`), `isPinned`
(default `false`), `isActive` (default `true`), `expiresAt` (ISO 8601 dengan zona waktu, harus di masa depan, `null` =
tanpa batas), `notify` (default `true`). Respons = item versi ADMIN + `pushQueued`.
**R4** — field R3, semua opsional, minimal satu selain `notify`. `notify` default `false`; `true` mengirim push lagi,
mis. saat mengaktifkan pengumuman. `expiresAt: null` menghapus batas.
**R5** — 204; id yang tidak ada → 404.

- Push ke semua HP (topik FCM `announcements`) dikirim bila pengumuman tampil dan `notify` bernilai `true`.
  `pushQueued: false` = tidak dikirim (nonaktif, `notify: false`, atau gagal dicatat); pengumumannya tetap tersimpan.
- Push: `data = { "type": "ANNOUNCEMENT", "announcementId", "category" }`, `body` paling banyak 150 karakter.
  Tidak masuk kotak notifikasi N1.
- `publishedAt` diisi saat pertama kali aktif dan tidak berubah sesudahnya.
- 503 SERVICE_UNAVAILABLE bila Firestore belum dikonfigurasi (`FIREBASE_SERVICE_ACCOUNT_FILE`) atau sedang gagal.

## 7. Alur status pengajuan

```text
SUBMITTED ──(J1 unggahan pertama)──► DOCUMENT_VERIFICATION
DOCUMENT_VERIFICATION ──(J4 REJECTED)──► DOCUMENT_REVISION ──(J5)──► DOCUMENT_VERIFICATION
DOCUMENT_VERIFICATION ──(J4: 4 dokumen VERIFIED)──► CREDIT_SCORING ──(skor otomatis)──► UNDER_REVIEW
UNDER_REVIEW ──(L1 APPROVE, analis)──► PENDING_APPROVAL
UNDER_REVIEW ──(L1 REQUEST_REVISION)──► DOCUMENT_REVISION
SUBMITTED | DOCUMENT_VERIFICATION | DOCUMENT_REVISION | UNDER_REVIEW ──(L1 REJECT)──► REJECTED
PENDING_APPROVAL ──(L3 APPROVE, pemutus)──► APPROVED
PENDING_APPROVAL ──(L3 REQUEST_REVISION)──► UNDER_REVIEW   (kembali ke analis)
PENDING_APPROVAL ──(L3 REJECT)──► REJECTED
APPROVED ──(AK1, Administrasi Kredit)──► AKAD_SCHEDULED ──(AK2 COMPLETE)──► COMPLETED
```

- `UNDER_REVIEW → APPROVED` langsung tidak lagi sah; tidak ada jalan mundur dari APPROVED.
- Status **aktif** (nasabah tidak bisa membuat pengajuan baru → 409 ACTIVE_APPLICATION_EXISTS): semua selain
  COMPLETED dan REJECTED, termasuk APPROVED dan AKAD_SCHEDULED.
- Status **sudah diputus** (`decidedAt` terisi): APPROVED, AKAD_SCHEDULED, COMPLETED, REJECTED.
- Status **final**: COMPLETED, REJECTED.
- Nasabah tidak pernah melihat PENDING_APPROVAL: di semua respons ditulis UNDER_REVIEW.
- Aksi pada status yang tidak sesuai → 409 INVALID_STATE_TRANSITION
  ("Status pengajuan sudah berubah. Muat ulang halaman…").

## 8. Enum

| Enum | Nilai |
|---|---|
| Peran | `NASABAH`, `STAFF`, `APPROVER`, `CREDIT_ADMIN`, `ADMIN` |
| Pelaku di linimasa (`actorRole`) | peran di atas + `SYSTEM` |
| Status pengajuan | `SUBMITTED`, `DOCUMENT_VERIFICATION`, `DOCUMENT_REVISION`, `CREDIT_SCORING`, `UNDER_REVIEW`, `PENDING_APPROVAL`, `APPROVED`, `AKAD_SCHEDULED`, `COMPLETED`, `REJECTED` |
| Status jadwal akad | `ACTIVE`, `RESCHEDULED`, `DONE`, `INACTIVE` |
| Aksi AK2 | `RESCHEDULE`, `COMPLETE` |
| Jenis dokumen | `KTP`, `NPWP`, `SLIP_GAJI`, `REKENING_KORAN` |
| Status dokumen | `PENDING`, `VERIFIED`, `REJECTED`, `SUPERSEDED` |
| Status pekerjaan | `KARYAWAN_TETAP`, `KARYAWAN_KONTRAK`, `PNS_BUMN`, `WIRASWASTA`, `PROFESIONAL` |
| Status pernikahan | `BELUM_MENIKAH`, `MENIKAH`, `CERAI` |
| Sumber DP | `TABUNGAN`, `HIBAH_KELUARGA`, `PENJUALAN_ASET`, `LAINNYA` |
| Tipe properti | `RUMAH`, `RUKO` |
| Status properti | `AVAILABLE`, `SOLD`, `INACTIVE` |
| Keputusan (L1, L3) | `APPROVE`, `REJECT`, `REQUEST_REVISION` |
| Tier risiko | `LOW`, `MEDIUM`, `HIGH` |
| Jenis simulasi | `INSTALLMENT`, `AFFORDABILITY` |
| Kanal konfirmasi | `WONDR_PUSH`, `WONDR_PIN` |
| Status konfirmasi | `PENDING`, `APPROVED`, `EXPIRED`, `DECLINED` |
| Platform perangkat | `android`, `ios` |
| Status undangan | `PENDING`, `ACCEPTED` |
| Jenis audit | `RATE`, `SIMULATION_PARAMETER`, `PROPERTY`, `USER` |

## 9. Kode error

★ = klien menampilkan `message` dari server.

| Kode | HTTP | Kapan | Pesan |
|---|---|---|---|
| VALIDATION_FAILED ★ | 400 | field wajib kosong / format salah (`details[]`) | pesan per field |
| TOKEN_MISSING | 401 | tanpa token | "Sesi kamu berakhir. Silakan masuk lagi." |
| TOKEN_EXPIRED | 401 | access token kedaluwarsa → refresh sekali | sama |
| TOKEN_INVALID | 401 | token rusak / dicabut / akun nonaktif | sama |
| CREDENTIALS_INVALID | 401 | login gagal: email tak terdaftar / password salah | "Email atau kata sandi salah." |
| ACCOUNT_INACTIVE ★ | 403 | login dengan password benar ke akun nonaktif | "Akun kamu sudah dinonaktifkan. Hubungi admin untuk mengaktifkannya kembali." |
| ROLE_FORBIDDEN | 403 | peran tidak berhak | "Peranmu tidak berhak melakukan aksi ini." |
| SAME_REVIEWER ★ | 403 | L3: pemutus adalah analis yang merekomendasikan | "Kamu yang merekomendasikan pengajuan ini, jadi keputusannya harus diambil pemutus lain." |
| CONSENT_REQUIRED | 403 | C1 belum disetujui | "Berikan persetujuan berbagi data wondr dulu sebelum mengajukan KPR." |
| NOT_FOUND ★ | 404 | data tidak ada / bukan milik / cabang lain / SPK belum terbit | pesan server |
| DUPLICATE ★ | 409 | email / nama sudah ada | pesan server |
| INVALID_STATE_TRANSITION ★ | 409 | status sudah berubah, atau aksi tidak sah untuk status sekarang (L3, AK1, AK2 punya pesan khusus) | default "Status pengajuan sudah berubah. Muat ulang halaman untuk melihat status terbaru." |
| DOCUMENTS_INCOMPLETE | 409 | dokumen yang diminta belum lengkap | "Dokumen yang diminta belum lengkap. Unggah semua dokumen dulu." |
| ACTIVE_APPLICATION_EXISTS | 409 | masih ada pengajuan aktif | "Kamu masih punya pengajuan yang sedang berjalan. Selesaikan dulu sebelum mengajukan lagi." |
| FILE_TOO_LARGE / PAYLOAD_TOO_LARGE | 413 | berkas > 5 MB | "Ukuran file maksimal 5 MB." |
| FILE_TYPE_UNSUPPORTED | 415 | format salah | "Format file belum didukung. Pakai PDF, JPG, atau PNG." |
| FILE_CONTENT_INVALID | 422 | file rusak, terlalu kecil, tidak terbaca, atau bukan jenis dokumen yang dipilih (`details.reason`) | sesuai `reason`, mis. "Isi file tidak sesuai dengan jenis dokumen yang dipilih. Periksa lagi file yang kamu unggah." |
| BUSINESS_RULE_VIOLATED ★ | 422 | aturan bisnis (usia, DP, tenor, akad ditandai selesai sebelum tanggalnya, …) | pesan server |
| UNIT_QUOTA_EXHAUSTED | 422 | I1 / L3 APPROVE: kuota unit properti habis | "Unit properti ini sudah habis terjual." |
| CONFIRMATION_REQUIRED | 422 | I1 tanpa `confirmationId` padahal wajib | "Konfirmasi pengajuan di wondr dulu sebelum mengirim pengajuan." |
| CONFIRMATION_NOT_APPROVED ★ | 422 | I1: `confirmationId` tidak bisa dipakai (`details.status`, lihat I0) | pesan server |
| RATE_LIMITED | 429 | terlalu sering | "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi." |
| INTERNAL_ERROR | 500 | galat server | "Terjadi kesalahan di server. Coba lagi beberapa saat lagi." |
| SERVICE_UNAVAILABLE | 503 | service / database turun | "Layanan sedang tidak tersedia. Coba lagi beberapa saat lagi." |
| AI_UNAVAILABLE, IDENTITY_VERIFICATION_UNAVAILABLE, CREDIT_BUREAU_UNAVAILABLE | 503 | integrasi tidak aktif (endpoint di luar handoff) | pesan server |

## 10. Waktu dan tanggal

- Semua waktu di JSON adalah **UTC** (akhiran `Z`). Klien mengonversi ke WIB untuk tampilan.
- Tanggal tanpa jam (`birthDate`, `revisionDueDate`, `dueDate`, `pksValidUntil`, `effectiveDate`) dikirim
  `YYYY-MM-DD` dan tidak dikonversi zona waktu.
- Tenggat dan "hari ini" dalam aturan bisnis dihitung dalam WIB, termasuk aturan jadwal akad (H+3 s.d. H+30, 08.00–15.00).
- `scheduledAt` akad **dikirim** klien dengan zona waktu (mis. `+07:00`); respons memakai UTC.
- Di database, kolom `TIMESTAMP` menyimpan jam UTC. Server Oracle **harus** berjalan dengan zona waktu UTC;
  bhap-api dan notification mengatur sesi ke UTC, service auth memakai `hibernate.jdbc.time_zone: UTC`.

## 11. Catatan implementasi dan hal yang masih terbuka

**Berbeda dari mock handoff, sudah disepakati di kode**

- **B3** dari data nasabah yang login (pengajuan terakhir, KTP, akun); `accountMasked` dari kolom
  `account_number` (terisi untuk nasabah SIM). Integrasi wondr sungguhan masih terbuka.
- **I0/I4** `wondrConfirmationToken` belum diverifikasi ke wondr: token apa pun (termasuk dummy) diterima
  untuk demo. Produksi wajib memverifikasinya ke wondr sebelum `APPROVED`.
- **G2/G3** `fixedPeriodMonths` baru informasi produk: cicilan dihitung dengan satu suku bunga
  (`interestRate`) sepanjang tenor. Bunga mengambang setelah masa fixed butuh angka dari bank (lihat §11 tabel).
- **I4/I5** tanpa persetujuan otomatis: push menunggu PIN dari aplikasi, atau kedaluwarsa.
- **O1** `approvalRate` 1 desimal (mengikuti §7.7; contoh `50` di handoff tetap valid sebagai number).
- **A4** mewajibkan access token.
- **F2** STAFF juga bisa membuka properti INACTIVE.
- **Urutan pemeriksaan** L3 dan AK1/AK2: role (403) → body (400) → ada & cabangnya (404) → status (409), berbeda dari
  urutan "role, ada, status, body" di dokumen 35.
- **Pengajuan APPROVED dari alur lama** (disetujui analis sebelum ada pemutus) tetap APPROVED, masuk antrean
  Administrasi Kredit dengan `decidedByRole: "STAFF"`; SPK-nya mencetak "Disetujui oleh analis (alur lama)".

**Masih terbuka (keputusan bank/tim)**

| Topik | Kondisi sekarang |
|---|---|
| T1 — login mobile lewat wondr (token exchange) | belum ada; mobile memakai A2 |
| T3 — tolak otomatis bila tenggat revisi lewat | belum ada job; tenggat hanya disimpan |
| T4 — STAFF dibatasi per cabang | **sudah**: STAFF, APPROVER, CREDIT_ADMIN hanya cabangnya (404 untuk cabang lain). `GET /dashboard/pipeline` (di luar handoff) juga: STAFF hanya cabangnya, ADMIN semua |
| Penugasan per petugas | belum ada: pengajuan masuk ke antrean cabang, semua petugas cabang itu melihatnya |
| Notifikasi ke petugas | belum ada: notifikasi hanya untuk nasabah; petugas memantau antrean (I2) |
| Cabang tanpa pemutus / Administrasi Kredit | pengajuan tertahan; hanya ditandai di O3 (`NO_ACTIVE_APPROVER`, `NO_ACTIVE_CREDIT_ADMIN`) |
| Libur nasional pada jadwal akad | tidak dicek |
| T12 — email undangan & set password | akun dibuat `PENDING` dengan password acak; belum ada email. Sementara web mengirim `password` awal di B6 |
| Konfirmasi wajib sebelum pengajuan | `REQUIRE_APPLICATION_CONFIRMATION` default `false` (demo); produksi sebaiknya `true` |
| Bunga floating setelah masa fixed | belum dihitung; perlu suku bunga floating (atau acuan + margin) dari bank |
| Integrasi wondr (B3, I4, I5) | dari data BHAP sendiri (lihat atas) |
| N5 — pengiriman push | lewat FCM; butuh service account Firebase (`PUSH_PROVIDER=fcm`), tanpa itu hanya dicatat ke log |

## 12. Endpoint di luar handoff

Tetap tersedia; tidak dipakai FE saat ini kecuali disebut.

| Method & path | Peran | Isi |
|---|---|---|
| `PATCH /users/me/password` | Semua | ganti password (`currentPassword`, `newPassword`); mencabut sesi lain |
| `PATCH /users/{id}/role` | ADMIN | ubah peran (pakai B7) |
| `GET /developers/{id}` | STAFF, ADMIN | detail developer |
| `DELETE /properties/{id}` | ADMIN | hapus properti; ditolak bila ada pengajuan aktif, menjadi INACTIVE bila punya riwayat |
| `GET /properties/{id}/images/{imageId}/file` | Publik | berkas foto (nilai `imageUrl`) |
| `GET /rates/{id}` | Publik | detail produk bunga |
| `GET /simulations`, `DELETE /simulations/{id}` | NASABAH | simulasi tersimpan |
| `POST /applications/{id}/documents/{docId}/assist` | STAFF (cabangnya), Pemilik (NASABAH) | baca dokumen dengan AI; bentuk respons nasabah di bawah |
| `GET /applications/{id}/score/explain` | petugas (cabangnya), ADMIN | penjelasan skor (AI); nasabah memakai I6 |
| `POST /applications/{id}/decision/draft-notes` | STAFF (cabangnya) | draf catatan keputusan (AI) |
| `POST /applications/{id}/identity-check` | STAFF (cabangnya) | cek Dukcapil (mock) |
| `POST /applications/{id}/credit-bureau-check` | STAFF (cabangnya) | cek biro kredit (mock) |
| `GET /dashboard/pipeline` | STAFF, ADMIN | jumlah & umur pengajuan per status; STAFF hanya cabangnya |

**Pemeriksaan dokumen oleh nasabah** (`POST /applications/{id}/documents/{docId}/assist` dengan token NASABAH
pemilik pengajuan). Gunanya: setelah mengunggah KTP, NPWP, atau slip gaji, nasabah bisa mengecek apakah
berkasnya terbaca jelas dan sesuai form, lalu mengunggah ulang sebelum diperiksa petugas.

- Hanya selama pengajuan masih menerima unggahan (SUBMITTED, DOCUMENT_VERIFICATION, DOCUMENT_REVISION).
  Selain itu → 422 BUSINESS_RULE_VIOLATED.
- Hanya KTP, NPWP, SLIP_GAJI. REKENING_KORAN → 422 BUSINESS_RULE_VIOLATED (`details.docType`).
- Tidak menulis apa pun (profil identitas hanya diisi dari pemeriksaan STAFF) dan tidak mengubah status.
- Tidak ada batas khusus di bhap-api; hanya batas umum gateway. Bukan pemilik → 404.
- Tanpa nilai hasil baca (NIK, nama, angka gaji), tanpa persen selisih, tanpa `suggestion` untuk staf.

```json
{ "data": {
    "documentsId": 151, "docType": "SLIP_GAJI",
    "result": "NEEDS_ATTENTION",
    "message": "Ada yang perlu diperhatikan pada dokumen ini.",
    "readability": "high",
    "checks": [
      { "field": "monthlyIncome", "status": "MISMATCH",
        "message": "Gaji di slip berbeda dengan yang kamu isi di form. Petugas akan memeriksanya." } ],
    "nextStep": null,
    "disclaimer": "Pemeriksaan otomatis untuk membantumu. Verifikasi resmi tetap dilakukan petugas." } }
```

| Field | Isi |
|---|---|
| `result` | `CLEAR` (terbaca dan sesuai) / `NEEDS_ATTENTION` |
| `readability` | keyakinan baca AI: `high` / `medium` / `low` |
| `checks[].status` | `OK`, `UNREADABLE` (tidak terbaca), `MISMATCH` (berbeda dengan form/akun), `WRONG_DOCUMENT` (bukan jenis yang diminta), `UNCLEAR` (berkas kurang jelas) |
| `nextStep` | ajakan unggah ulang bila masalahnya kualitas berkas (tidak terbaca, buram, salah jenis); `null` bila tidak perlu |

STAFF tetap menerima respons lengkap (`extractedFields`, `findings`, `suggestion`, `savedToProfile`) tanpa
batasan status maupun batas panggilan.

## 13. Postman

File: `BHAP API v1 (Handoff).postman_collection.json` (root repo). Nama request diawali ID handoff.
Collection lama `BHAP API By BNI.postman_collection.json` sudah dihapus; semua endpoint-nya ada di sini.

1. Impor, lalu pastikan variabel `baseUrl` = `http://localhost:8080/api/v1`.
2. Jalankan folder **A Auth**: login andi (NASABAH), STAFF, ADMIN, APPROVER (`approver1@example.com`),
   CREDIT_ADMIN (`adk1@example.com`), lalu register + login nasabah baru. Token tersimpan otomatis.
   Password akun contoh: `rahasia123` (server publik memakai password lain, lihat `scripts/set-password.sh`).
3. Folder **D** (cabang) dijalankan sebelum **B**, lalu **E, F, G** menyimpan ID developer, properti, dan bunga.
4. Alur pengajuan memakai nasabah baru: **C1** (persetujuan) → **I1** → **I4/I5** → **J1** ×4 (pilih berkas di tab Body)
   → **J4** tolak SLIP_GAJI → **J1** unggah ulang → **J5** → **J4** ×4 (STAFF) → **K1/K2** → **L1** rekomendasi
   → **L3** dikembalikan → **L1** ulang → **L3** setujui → folder **S Akad & SPK**: **AK1** → **AK3** → **AK2** ubah jadwal
   → **AK4** unduh SPK. **AK2 COMPLETE** di run otomatis mendapat 422 karena jadwalnya selalu di masa depan.
   Pengajuan dibuat di cabang STAFF yang login, karena petugas hanya melihat cabangnya.
5. Folder **Z** logout semua sesi.

Setiap request punya tes kode HTTP, jadi bisa dijalankan dengan Collection Runner.
Request selain GET mengubah data: pakai hanya di database development.
Setiap request punya contoh respons hasil menjalankan collection dari atas ke bawah di BHAP Dev
(token di contoh diganti placeholder). Beberapa request punya contoh tambahan untuk skenario lain (error I1,
error L1/L3 dan AK1–AK4 termasuk **AK2 COMPLETE** 200 pada tanggal akad, skenario I6, pemeriksaan dokumen
nasabah); yang tidak bisa dimunculkan lewat run biasa dihasilkan dari kode service yang sama.

Memperbarui semua contoh (auth, bhap-api, notification, dan gateway harus menyala; **mengubah data dev DB**):

```bash
cd bhap-api && npm run postman:refresh
```

Script-nya ada di `bhap-api/scripts/postman/`.
