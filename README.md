# BHAP By BNI — API

Backend platform pengajuan Griya **BHAP by BNI**: dari
mencari properti dan menyimulasikan cicilan, mengajukan KPR, mengunggah dokumen,
verifikasi dan credit scoring, sampai keputusan petugas dan email pemberitahuan.

> Keputusan kredit melalui analis (`STAFF`, rekomendasi) lalu pemutus
> (`APPROVER`); akad dan SPK oleh Administrasi Kredit (`CREDIT_ADMIN`).
> SPK adalah dokumen prototipe, bukan dokumen resmi BNI.


## Daftar isi

- [Arsitektur](#arsitektur)
- [Teknologi](#teknologi)
- [Struktur repository](#struktur-repository)
- [Menjalankan di lokal](#menjalankan-di-lokal)
- [Menjalankan dengan Docker](#menjalankan-dengan-docker)
- [Alur bisnis](#alur-bisnis)
- [API](#api)
- [Database](#database)
- [Konfigurasi](#konfigurasi)
- [Keamanan](#keamanan)
- [Log dan penelusuran](#log-dan-penelusuran)
- [Testing](#testing)
- [Keterbatasan yang diketahui](#keterbatasan-yang-diketahui)

## Arsitektur

```mermaid
flowchart LR
    C[Web / Mobile] --> G[Gateway Nginx :8080]
    G -->|/api/v1/auth, /api/v1/users| A[auth :3001<br/>Spring Boot]
    G -->|/api/v1/ lainnya| B[bhap-api :3000<br/>Express]
    A --> O[(Oracle)]
    A --> R[(Redis)]
    B --> O
    B -->|event dari outbox| Q[[RabbitMQ]]
    Q --> N[notification<br/>health :3002]
    N --> O
    N -->|SMTP| E[Email pemohon]
```

| Service | Tanggung jawab | Detail |
| --- | --- | --- |
| **gateway** | Satu pintu masuk: routing, rate limit per IP, `traceId`, error JSON seragam | [gateway/README.md](gateway/README.md) |
| **auth** | Register, login, refresh, logout, profil, password, administrasi akun. Satu-satunya penerbit token | [auth/](auth/) |
| **bhap-api** | Properti, bunga, simulasi, pengajuan, dokumen, scoring, keputusan, dashboard | [bhap-api/README.md](bhap-api/README.md) |
| **notification** | Mengirim email saat status pengajuan berubah. Tidak punya API publik | [notification/README.md](notification/README.md) |

Keputusan desain utama:

- **Satu penulis per tabel.** Keempat bagian berbagi satu skema Oracle, tetapi
  setiap tabel hanya ditulis satu service.
- **Token RS256.** `auth` menandatangani dengan private key; `bhap-api` hanya
  memegang public key. Keduanya membaca ulang peran dan status aktif dari
  database di setiap request, jadi akun yang dinonaktifkan langsung tertolak.
- **Transactional outbox.** Perubahan status dan event-nya ditulis dalam satu
  transaksi, lalu dikirim ke RabbitMQ. RabbitMQ mati tidak menggagalkan
  pengajuan dan tidak menghilangkan notifikasi.
- **Integrasi luar opsional.** Tanpa kunci AI, e-KYC, atau biro kredit, aplikasi
  tetap jalan; hanya endpoint terkait yang menjawab `503`.

## Teknologi

| Area | Dipakai |
| --- | --- |
| auth | Java 25, Spring Boot 4.2, Spring Data JPA, JJWT, Maven Wrapper |
| bhap-api, notification | Node.js (≥ 20, image memakai 24), ES Modules, zod, pino, Sequelize 6 (dialect oracle, di atas node-oracledb thin) |
| bhap-api | Express 4, multer; tanpa Oracle Instant Client (node-oracledb thin) |
| Data dan pesan | Oracle Database Free 23ai, Redis 7, RabbitMQ 4 |
| Gateway | Nginx 1.27 |
| Observability | Grafana Cloud Loki, Grafana Alloy |
| Third Partu | Google Gemini, Supabase Storage, SMTP (mis. Brevo) |

## Struktur repository

```
.
├── auth/            service autentikasi (Java)
├── bhap-api/        API bisnis (Node) + sql/ skema database
├── notification/    konsumen event, pengirim email (Node)
├── gateway/         konfigurasi Nginx (Windows dan Docker)
├── docs/            ERD database
├── docker-compose.yml   seluruh backend dalam container
└── DOCKER.md            panduan build, run, dan push image
```

`bhap-api` berlapis `routes → controllers → services → repositories`. Service
tidak meng-import repository maupun paket npm (dirakit di `container.js`), dan
aturan ini dijaga oleh `test/architecture.test.js`.

## Menjalankan di lokal

Contoh perintah memakai PowerShell, dijalankan dari folder root.

### Yang harus terpasang

- JDK 25 atau lebih baru
- Node.js 20 atau lebih baru
- Docker Desktop
- OpenSSL (sudah ikut di Git Bash)
- SQL Developer atau ekstensi Oracle untuk VS Code

### 1. Kunci JWT

Lewati jika `private.pem` dan `public.pem` sudah ada. Private key tidak ikut di
git, jadi setelah clone Anda perlu membuat **sepasang** baru (Git Bash):

```bash
cd auth/src/main/resources/keys
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out private.pem
openssl pkey -in private.pem -pubout -out public.pem
```

### 2. File konfigurasi

```powershell
Copy-Item auth/secrets.example.yaml auth/secrets.yaml
Copy-Item bhap-api/.env.example     bhap-api/.env
Copy-Item notification/.env.example notification/.env
```

Isi password database di ketiganya (`ORACLE_PWD` juga di `bhap-api/.env`).
Jangan menimpa file yang sudah ada.

Kredensial Loki di `auth/secrets.yaml` hanya diperlukan untuk mengirim log ke
Grafana; tanpa itu pengiriman log gagal, log di console tetap ada.

### 3. Infrastruktur

```powershell
# Oracle (pertama kali sekitar 5 menit)
cd bhap-api; docker compose up -d; cd ..

# Redis untuk auth
docker run -d --name bhap-redis -p 127.0.0.1:6379:6379 redis:7-alpine

# RabbitMQ + Mailpit (SMTP tiruan)
cd notification; docker compose up -d; cd ..
```

Jika port 5672 sudah terpakai, isi `RABBITMQ_PORT=5673` dan
`RABBITMQ_MANAGEMENT_PORT=15673` di `notification/.env`, lalu ubah port pada
`RABBITMQ_URL` di `notification/.env` **dan** `bhap-api/.env`.

### 4. Database

Login sebagai `SYSTEM` ke `localhost:1521/FREEPDB1` dan buat user aplikasi:

```sql
CREATE USER ALP_DEV IDENTIFIED BY "ganti_password_ini";
GRANT CONNECT, RESOURCE, CREATE VIEW, UNLIMITED TABLESPACE TO ALP_DEV;
```

Lalu login sebagai `ALP_DEV` dan jalankan dengan **Run Script (F5)**:

1. `bhap-api/sql/00-run-all.sql` — skema, data contoh, view, index
2. `notification/sql/01-notifications.sql` lalu `notification/sql/03-push-channel.sql` — tabel notifikasi (email + push)

> **Perhatian:** `00-run-all.sql` menghapus tabel lama lalu membangun ulang. Untuk
> database yang sudah berisi data, jalankan hanya migrasi yang belum:
> `09-identitas-pemohon.sql`, `11-outbox.sql`, dan skrip notifikasi.

Akun contoh belum bisa login karena hash password-nya penanda. Buat hash lalu
jalankan `UPDATE` yang dicetak:

```powershell
cd bhap-api; npm install
node scripts/hash-password.js rahasia123 --all
```

| Akun contoh | Peran |
| --- | --- |
| `admin@example.com` | ADMIN |
| `staff1@example.com`, `staff2@example.com` | STAFF |
| `andi@example.com` (dan enam lainnya) | NASABAH |

Terakhir, enkripsi data nasabah (sekali, dan setiap kali seed dijalankan ulang).
Isi dulu kunci yang **sama** di `bhap-api/.env` (`FIELD_ENCRYPTION_KEY`) dan
`auth/secrets.yaml` (`app.field-encryption-key`), buat dengan `openssl rand -base64 32`:

1. `auth/sql/02-outbox.sql`, `auth/sql/03-pii-phone.sql`, `auth/sql/04-pii-name-email.sql`,
   `auth/sql/05-wondr-account.sql`, dan `notification/sql/02-mask-recipient.sql` (Run Script, sebagai
   user aplikasi, auth berhenti)
2. `cd bhap-api; npm run db:encrypt-pii` — dengan bhap-api **berhenti** (termasuk NIK contoh dari
   `sql/16-fe-requests.sql`)
3. Nama, email, nomor HP, dan nomor rekening lama dienkripsi otomatis oleh auth saat start (termasuk
   mengisi `email_hash` untuk login).
4. `cd bhap-api; npm run seed:files` — berkas placeholder (PDF/PNG) untuk dokumen dan foto SIM, supaya
   unduh dokumen contoh tidak 404 (hanya `STORAGE_PROVIDER=local`, tidak menimpa berkas yang ada).

### 5. Jalankan service

Satu terminal per service:

```powershell
cd auth; .\mvnw.cmd spring-boot:run              # :3001
cd bhap-api; npm install; npm run dev            # :3000
cd notification; npm install; npm run dev        # health :3002
cd gateway; .\gateway.cmd start                  # :8080
```

### 6. Check Health Service

| Alamat | Yang diharapkan |
| --- | --- |
| http://localhost:8080/gateway/health | gateway hidup |
| http://localhost:8080/api/v1/health | bhap-api dan database `up` |
| http://127.0.0.1:3002/health | database dan RabbitMQ `up` |
| http://localhost:3000/api/v1/docs/ | Swagger UI bhap-api |
| http://localhost:8025 | email yang tertangkap Mailpit |

Klien web dan mobile memakai base URL `http://localhost:8080/api/v1`.

### Daftar port

| Port | Dipakai oleh |
| --- | --- |
| 8080 | gateway |
| 3000 / 3001 / 3002 | bhap-api / auth / health notification |
| 1521 | Oracle |
| 6379 | Redis |
| 5672 / 15672 | RabbitMQ / dashboard-nya |
| 1025 / 8025 | Mailpit SMTP / web |
| 12345 | UI Grafana Alloy |

## Menjalankan dengan Docker

```powershell
docker compose build
docker compose up -d
```

Stack ini berisi gateway, auth, bhap-api, notification, Redis, RabbitMQ, dan
Mailpit. **Oracle tidak termasuk**: pakai database yang sudah disiapkan di atas.
Prasyarat, port, dan cara push image ada di [DOCKER.md](DOCKER.md).

## Alur bisnis

### Peran

| Peran | Bisa |
| --- | --- |
| **NASABAH** | simulasi, mengajukan KPR, mengunggah dokumen, memantau pengajuannya sendiri |
| **STAFF** (analis) | verifikasi dokumen, scoring, cek identitas dan biro kredit, merekomendasikan ke pemutus atau menolak (cabangnya saja) |
| **APPROVER** (pemutus) | menyetujui, mengembalikan ke analis, atau menolak pengajuan `PENDING_APPROVAL` (cabangnya saja; bukan pengajuan yang ia rekomendasikan sendiri) |
| **CREDIT_ADMIN** (Administrasi Kredit) | menjadwalkan / mengubah jadwal akad, menerbitkan SPK, menandai akad selesai (cabangnya saja) |
| **ADMIN** | developer, properti, bunga, akun, dashboard. **Tidak** memutus pengajuan |

### Status pengajuan

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED: nasabah mengajukan
    SUBMITTED --> DOCUMENT_VERIFICATION: dokumen pertama diunggah
    DOCUMENT_VERIFICATION --> CREDIT_SCORING: KTP, NPWP, slip gaji terverifikasi
    CREDIT_SCORING --> UNDER_REVIEW: skor dihitung otomatis
    UNDER_REVIEW --> PENDING_APPROVAL: analis merekomendasikan
    UNDER_REVIEW --> REJECTED: analis menolak
    UNDER_REVIEW --> DOCUMENT_REVISION: analis minta revisi dokumen
    DOCUMENT_REVISION --> DOCUMENT_VERIFICATION: nasabah unggah ulang
    PENDING_APPROVAL --> APPROVED: pemutus menyetujui
    PENDING_APPROVAL --> UNDER_REVIEW: pemutus mengembalikan ke analis
    PENDING_APPROVAL --> REJECTED: pemutus menolak
    APPROVED --> AKAD_SCHEDULED: akad dijadwalkan, SPK terbit
    AKAD_SCHEDULED --> COMPLETED: akad selesai
    COMPLETED --> [*]
    REJECTED --> [*]
```

### Aturan pengajuan

- Properti harus `AVAILABLE`; usia pemohon minimal 21 tahun.
- Tenor 12–360 bulan (juga dibatasi produk bunganya), uang muka 10–90%.
- Harga properti dan bunga dibekukan saat pengajuan dibuat.
- Cicilan memakai rumus anuitas, dibulatkan ke rupiah penuh.
- Meminta revisi mengembalikan dokumen terverifikasi ke `PENDING`.
- Menyetujui pengajuan berisiko `HIGH` wajib disertai catatan.

### Credit scoring

Berbasis aturan dan deterministik; AI tidak pernah menghitung atau mengubah skor.

| Komponen | Bobot | Nilai penuh bila |
| --- | --- | --- |
| DSR | 35 | ≤ 70% dari batas DSR |
| Status pekerjaan | 20 | karyawan tetap |
| Uang muka | 20 | ≥ 30% |
| Masa kerja | 15 | ≥ 36 bulan |
| Usia | 10 | 25–45 tahun |

Skor ≥ 80 = `LOW`, ≥ 60 = `MEDIUM`, selain itu `HIGH`. DSR di atas batas
(default 35%) selalu `HIGH`.

### Creds Third Party

| Fitur | Aktif bila | Catatan |
| --- | --- | --- |
| Baca dokumen dengan AI | `GEMINI_API_KEY` | hasil KTP/NPWP disimpan ke `gry_applicant_identities` |
| Penjelasan skor dan draf catatan | `GEMINI_API_KEY` | tidak mengubah skor atau keputusan |
| Cek identitas (Dukcapil) | `EKYC_PROVIDER` | `mock` untuk demo |
| Cek riwayat kredit | `SLIK_OJK_PROVIDER` | `mock` untuk demo |

Adapter e-KYC dan biro kredit masih **template**: sesuaikan dengan API vendor
berlisensi yang dipakai. Itu bukan akses langsung ke Dukcapil atau SLIK OJK.
Sebelum mengirim dokumen nasabah ke Gemini, periksa ketentuan pemakaian data pada
paket yang Anda gunakan.

## API

Semua path berawalan `/api/v1`.

### Format response

```json
{ "data": { } }
{ "data": [ ], "meta": { "page": 1, "pageSize": 20, "total": 0, "totalPages": 1 } }
{ "error": { "code": "VALIDATION_FAILED", "message": "...", "traceId": "..." } }
```

Endpoint terproteksi memakai header `Authorization: Bearer <accessToken>`.
Access token berlaku 15 menit. Refresh token berlaku 30 hari, diganti setiap kali
dipakai, dan dikirim sebagai cookie `httpOnly` (web) maupun di body (mobile).

### Contoh login

```powershell
$login = Invoke-RestMethod http://localhost:8080/api/v1/auth/login -Method Post `
  -ContentType 'application/json' `
  -Body '{"email":"andi@example.com","password":"rahasia123"}'
$headers = @{ Authorization = "Bearer $($login.data.accessToken)" }
Invoke-RestMethod http://localhost:8080/api/v1/applications -Headers $headers
```

### auth

| Method dan path | Akses |
| --- | --- |
| `POST /auth/register` · `/auth/login` · `/auth/refresh` · `/auth/logout` | publik |
| `GET`, `PATCH /users/me` · `PATCH /users/me/password` | login |
| `GET`, `POST /users` · `PATCH /users/:id/role` · `PATCH /users/:id/status` | ADMIN |

### bhap-api

| Method dan path | Akses |
| --- | --- |
| `GET /health` | publik |
| `GET /properties` · `/properties/:id` | publik |
| `GET /properties/:id/images` · `/properties/:id/images/:imageId/file` | publik |
| `GET /rates` · `/rates/:id` | publik |
| `POST /simulations/installment` · `/simulations/affordability` | publik |
| `GET`, `POST /simulations` · `DELETE /simulations/:id` | NASABAH |
| `POST /properties` · `PATCH`, `DELETE /properties/:id` · `PATCH /properties/:id/status` | ADMIN |
| `POST /properties/:id/images` · `PATCH .../:imageId/primary` · `DELETE .../:imageId` | ADMIN |
| `POST /rates` · `PATCH /rates/:id` | ADMIN |
| `GET /developers` · `/developers/:id` | STAFF, ADMIN |
| `POST /developers` · `PATCH /developers/:id` | ADMIN |
| `POST /applications` | NASABAH |
| `GET /applications` · `/applications/:id` · `/applications/:id/timeline` | login (nasabah hanya miliknya) |
| `POST /applications/:id/documents` | NASABAH pemilik |
| `GET /applications/:id/documents` · `.../:docId/file` | pemilik, STAFF, ADMIN |
| `PATCH /applications/:id/documents/:docId/verify` · `POST .../:docId/assist` | STAFF |
| `GET /applications/:id/score` · `/score/explain` | pemilik, STAFF, ADMIN |
| `POST /applications/:id/score` · `/decision` · `/decision/draft-notes` | STAFF |
| `POST /applications/:id/identity-check` · `/credit-bureau-check` | STAFF |
| `GET /dashboard/summary` · `/by-city` · `/pipeline` | STAFF, ADMIN |

Unggahan: dokumen PDF/JPG/PNG, foto properti JPG/PNG, maksimal 5 MB, jenis berkas
diperiksa dari isinya. Kontrak lengkap per endpoint (API Handoff A1–Q1) ada di
[docs/API-BHAP.md](docs/API-BHAP.md). Untuk Postman, impor
[BHAP API v1 (Handoff).postman_collection.json](<BHAP API v1 (Handoff).postman_collection.json>)
(semua service). Contoh lain ada di
[bhap-api/docs/api.http](bhap-api/docs/api.http) dan
[bhap-api/docs/curl.md](bhap-api/docs/curl.md). Integrasi push notification untuk
aplikasi mobile: [docs/PUSH-NOTIFICATION-MOBILE.md](docs/PUSH-NOTIFICATION-MOBILE.md).

## Database

![ERD BHAP](docs/erd-bhap.drawio.png)

ERD dibuat oleh `node scripts/erd/build-erd.mjs` dari [scripts/erd/schema.json](scripts/erd/schema.json),
menghasilkan [docs/erd-bhap.drawio](docs/erd-bhap.drawio) (bisa diedit di [app.diagrams.net](https://app.diagrams.net)),
[docs/erd-bhap.svg](docs/erd-bhap.svg), dan PNG di atas. Setelah menambah tabel atau kolom lewat SQL baru,
perbarui `schema.json` lalu jalankan ulang skripnya.

| Ditulis oleh | Tabel |
| --- | --- |
| auth | `gry_app_users`, `gry_auth_outbox_events` |
| bhap-api | `gry_developers`, `gry_properties`, `gry_property_images`, `gry_property_facilities`, `gry_rates`, `gry_branches`, `gry_simulation_parameters`, `gry_applicant_identities`, `gry_devices`, `gry_inbox_notifications`, `gry_audit_logs`, `gry_applications`, `gry_simulations`, `gry_application_counters`, `gry_documents`, `gry_scores`, `gry_status_history`, `gry_approvals`, `gry_revision_requests`, `gry_app_confirmations`, `gry_outbox_events`, `gry_akad_schedules`, `gry_credit_letters` |
| notification | `gry_notifications` |

Skema dikelola dengan skrip SQL di [bhap-api/sql/](bhap-api/sql/); tidak ada
migrasi otomatis (Hibernate `ddl-auto: none`).

## Konfigurasi

Daftar lengkap beserta penjelasannya ada di file contoh masing-masing.

| Service | File | Yang penting |
| --- | --- | --- |
| auth | [application.yaml](auth/src/main/resources/application.yaml), [secrets.example.yaml](auth/secrets.example.yaml) | database, Redis, JWT, `app.cors-origins`, `app.cookie-secure` |
| bhap-api | [.env.example](bhap-api/.env.example) | `DB_*`, `JWT_PUBLIC_KEY_PATH`, `CORS_ORIGINS`, `STORAGE_PROVIDER`, `DSR_LIMIT_PERCENT`, `RABBITMQ_URL` |
| notification | [.env.example](notification/.env.example) | `DB_*`, `RABBITMQ_URL`, `EMAIL_PROVIDER`, `SMTP_*`, `APP_BASE_URL` |
| gateway | [gateway/README.md](gateway/README.md) | `GATEWAY_PORT`, `AUTH_UPSTREAM`, `API_UPSTREAM`, `GATEWAY_CORS_ORIGINS` |
| Docker (semua) | [.env.example](.env.example) | `WEB_ORIGINS`, `AUTH_COOKIE_*`, `GATEWAY_*`, database, RabbitMQ |

Nilai yang **harus sama** antar service:

- issuer dan audience JWT (`bhap-auth`, `bhap-business`)
- pasangan kunci JWT
- daftar origin CORS (auth, bhap-api, gateway). Di Docker cukup satu
  `WEB_ORIGINS` di `.env` root; nilai `CORS_ORIGINS` di `bhap-api/.env` ditimpa.
  Origin yang ditolak tercatat di log bhap-api (`origin ditolak CORS`) dan auth
  (`Reject: '...' origin is not allowed`)
- `RABBITMQ_URL` dan `RABBITMQ_EXCHANGE` (bhap-api, notification)

Jangan commit `.env`, `secrets.yaml`, private key, atau berkas unggahan nasabah.

## Keamanan

- Password di-hash dengan bcrypt; refresh token disimpan sebagai hash di Redis.
- Login dibatasi dua lapis: per IP di gateway, dan 5 kegagalan per 15 menit per
  email di auth.
- Identitas dan peran hanya diambil dari token dan database, tidak dari input.
- Pengajuan milik orang lain dijawab `404`, bukan `403`.
- Dokumen nasabah hanya bisa diunduh lewat endpoint terautentikasi.
- Email notifikasi tidak memuat nominal, skor, NIK, atau catatan petugas.
- **Data nasabah terenkripsi di database** (AES-256-GCM, format `enc:v1:…`):
  NIK dan seluruh data KTP/NPWP, tanggal lahir, penghasilan, cicilan berjalan,
  alamat, status kawin, perusahaan, jabatan, dan nomor HP. Repository
  mendekripsi saat membaca, jadi response API tetap berisi nilai asli. Kunci:
  `FIELD_ENCRYPTION_KEY` (bhap-api) = `app.field-encryption-key` (auth).
  **Kunci hilang = data hilang**, simpan cadangannya.
- **Nama dan email user juga terenkripsi.** Login dan cek email ganda memakai
  `email_hash` (blind index HMAC-SHA256, UNIQUE). Pencarian nama/email (daftar
  user, pencarian pengajuan) dicocokkan di aplikasi setelah didekripsi. View
  laporan SQL di `05-laporan.sql` tidak lagi memakai nama/email: user
  ditampilkan sebagai `app_users_id`, akun UJI dikenali dari `password_hash`
  simulasi, dan `gry_query_utama` mencari uji0001 lewat pengajuan
  `UJI-000500`. Payload outbox menyimpan nama/email terenkripsi; relay
  mendekripsinya tepat sebelum publish. Riwayat notifikasi menyimpan email
  penerima ter-mask.
- **Log me-mask data nasabah**: NIK `3201********0001`, HP `0812*****890`,
  email `b***@example.com`, nama `B*** S***`; kredensial, penghasilan, dan
  tanggal lahir menjadi `[REDACTED]`. Berlaku di console maupun Loki.

## Log dan penelusuran

Log dikirim ke Grafana Cloud Loki dengan label `app`:

| Label | Sumber | Diatur di |
| --- | --- | --- |
| `bhap-gateway` | gateway Windows lewat Alloy | `gateway/.env` |
| `bhap-auth` | auth | `application.yaml` dan `secrets.yaml` |
| `bhap-api` | bhap-api | `bhap-api/.env` |
| `bhap-notification` | notification | `notification/.env` |

Kirim log gateway Windows:

```powershell
cd gateway; docker compose -f docker-compose.logs.yml up -d
```

Setiap request punya `traceId` (header `x-trace-id`, juga ada di body error) yang
diteruskan dari gateway sampai email terkirim. Untuk menelusurinya:

```logql
{app=~"bhap-.*"} |= "<traceId>"
```