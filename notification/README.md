# BHAP notification-service

Mengirim email ke pemohon setiap kali status pengajuan KPR berubah. Tidak punya
API publik: ia hanya **mendengarkan event dari RabbitMQ** yang diterbitkan
bhap-api.

```
bhap-api ──(outbox + relay)──► RabbitMQ [bhap.events] ──► notification-service ──► SMTP ──► email pemohon
                                                     application.status_changed
```

## Email yang dikirim

| Perubahan status | Email |
| --- | --- |
| (baru) → `SUBMITTED` | Pengajuan sudah diterima, silakan unggah dokumen |
| `SUBMITTED` → `DOCUMENT_VERIFICATION` | Dokumen sedang diverifikasi |
| `UNDER_REVIEW` → `DOCUMENT_VERIFICATION` | Perlu perbaikan dokumen |
| → `UNDER_REVIEW` | Dokumen lengkap, sedang ditinjau |
| → `APPROVED` | Disetujui |
| → `REJECTED` | Belum dapat disetujui |
| → `CREDIT_SCORING` | *tidak ada*: di bhap-api langsung berlanjut ke `UNDER_REVIEW` di transaksi yang sama |

Isi email sengaja minim: nomor pengajuan, status, dan tautan ke aplikasi
(`APP_BASE_URL`). Tidak ada nominal, skor, NIK, atau catatan petugas. Template
ada di `src/notifications/templates.js`.

## Menjalankan (dev)

1. **Infrastruktur**: RabbitMQ + Mailpit (SMTP palsu, semua email tertangkap)
   ```bash
   docker compose up -d
   ```
   - Dashboard RabbitMQ: http://localhost:15672 (user `bhap` / `bhap-dev-password`)
   - Kotak masuk Mailpit: http://localhost:8025

   Port 5672 sudah dipakai RabbitMQ lain? Isi `RABBITMQ_PORT` /
   `RABBITMQ_MANAGEMENT_PORT` di `.env` (mis. 5673/15673) dan sesuaikan port di
   `RABBITMQ_URL`, di sini **dan** di `bhap-api/.env`.

2. **Database**: jalankan sekali
   - `sql/01-notifications.sql` (tabel milik service ini, `gry_notifications`)
   - `../bhap-api/sql/11-outbox.sql` (tabel outbox milik bhap-api)

3. **Service**
   ```bash
   cp .env.example .env   # lalu isi DB_*
   npm install
   npm run dev
   ```
   Health: http://127.0.0.1:3002/health

4. Jalankan/restart bhap-api (dengan `RABBITMQ_URL` terisi), buat pengajuan,
   lalu lihat emailnya di Mailpit.

## Keandalan

| Situasi | Yang terjadi |
| --- | --- |
| RabbitMQ mati | bhap-api tetap jalan; event menunggu di `gry_outbox_events`. Kedua service menyambung ulang sendiri. |
| Event terkirim dua kali | Baris `gry_notifications` per `eventId` mencegah email ganda. |
| Dua salinan diproses bersamaan | Hanya satu yang berhasil **mengklaim** baris (`PENDING → SENDING`); yang lain dicoba lagi nanti dan biasanya sudah `SENT`. |
| SMTP gagal | Dicoba lagi lewat queue retry (`NOTIFICATION_RETRY_DELAY_MS`, default 30 detik), total `NOTIFICATION_MAX_ATTEMPTS` (default 5) kali. |
| Tetap gagal / event rusak | Masuk DLQ `notification.application-events.dlq`, baris notifikasi `FAILED`. |
| Service mati saat mengirim | Pesan belum di-ack, jadi broker mengirim ulang; klaim kedaluwarsa setelah 60 detik. |

Queue yang dibuat service ini:

| Queue | Fungsi |
| --- | --- |
| `notification.application-events` | Antrean utama (binding `application.status_changed` dari `bhap.events`) |
| `notification.application-events.retry` | Penundaan sebelum dicoba lagi (TTL, lalu kembali ke antrean utama) |
| `notification.application-events.dlq` | Gagal permanen; periksa di dashboard, bisa dipindah ulang ("Move messages") ke antrean utama |

Mengubah `NOTIFICATION_RETRY_DELAY_MS` setelah queue retry dibuat: hapus dulu
queue `notification.application-events.retry` di dashboard, lalu restart
service. Argumen queue RabbitMQ tidak bisa diubah setelah dibuat.

## Email sungguhan

`EMAIL_PROVIDER=smtp` dengan SMTP layanan email (Amazon SES, Brevo, Mailgun,
...): isi `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`,
dan `EMAIL_FROM` dengan domain yang sudah diverifikasi (SPF/DKIM) di layanan
itu. `EMAIL_PROVIDER=log` tidak mengirim apa pun, hanya mencatat subjek ke log.

## Log

Label Grafana: `{app="bhap-notification"}`. Setiap baris memuat `eventId`,
`traceId` (sama dengan traceId request di bhap-api), `applicationsId`, dan
`appUsersId`. Alamat email tidak pernah ditulis ke log.

## Test

```bash
npm test
```
