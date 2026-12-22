# BHAP notification-service

Mengirim email dan push notification ke pemohon setiap kali status pengajuan
KPR berubah. Tidak punya API publik: ia hanya **mendengarkan event dari
RabbitMQ** yang diterbitkan bhap-api.

```
bhap-api ──(outbox + relay)──► RabbitMQ [bhap.events] ──► notification-service ──┬─► SMTP ──► email pemohon
                                                     application.status_changed  └─► FCM  ──► HP pemohon (Android/iOS)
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

## Push notification

Untuk perubahan status yang sama dengan email, push dikirim ke setiap HP yang
ada di `data.devices` pada event. bhap-api mengisinya dari `gry_devices`
(N5 `POST /devices`), hanya token yang didaftarkan ulang dalam 60 hari
terakhir, maksimal 10 HP. Service ini tidak membaca tabel milik bhap-api.

```
notification: { title: "Selamat, Pengajuan Disetujui",
                body:  "Selamat! Pengajuan KPR KPR-2026-0002 disetujui. Petugas akan segera menghubungi kamu." }
data:         { type: "APPLICATION_STATUS", applicationsId: "81",
                applicationNumber: "KPR-2026-0002", toStatus: "APPROVED" }
```

- Tanpa nama/email pemohon: push tampil di layar kunci HP.
- `data` dipakai aplikasi untuk membuka detail pengajuan saat notifikasi diketuk.
- Registrasi (`user.registered`) hanya email: belum ada HP terdaftar.
- Aplikasi memanggil N6 `DELETE /devices/{pushToken}` saat logout.
- **Pengumuman** (`announcement.published`): satu push ke topik FCM
  `announcements` (`FCM_ANNOUNCEMENT_TOPIC`), bukan per HP, dan tanpa email.
  Tidak dicatat di `gry_notifications` karena tabel itu per penerima. Gagal
  dicoba lagi seperti push biasa. Lihat `docs/PENGUMUMAN-FIRESTORE.md`.

Setiap saluran punya baris sendiri di `gry_notifications` (`channel` = `EMAIL`
/ `PUSH`, UNIQUE `event_id + channel`):

| Hasil push | Status baris PUSH |
| --- | --- |
| Minimal satu HP menerima | `SENT`; HP yang gagal dicatat di `last_error` (token di-mask) |
| Tidak ada yang menerima, FCM gangguan sementara (429/5xx/jaringan) | dicoba lagi seperti email, lalu `FAILED` |
| Semua token mati (`UNREGISTERED`, `INVALID_ARGUMENT`, `SENDER_ID_MISMATCH`) | langsung `FAILED`, tidak dicoba lagi |
| Email gagal tapi push terkirim (atau sebaliknya) | yang terkirim tetap `SENT` dan tidak diulang saat retry |

**Konfigurasi**

| Env | Isi |
| --- | --- |
| `PUSH_PROVIDER=log` | Default. Tidak mengirim, hanya mencatat judul + 6 karakter terakhir token |
| `PUSH_PROVIDER=fcm` | Firebase Cloud Messaging HTTP v1 (Android dan iOS) |
| `FIREBASE_SERVICE_ACCOUNT_FILE` | Wajib untuk `fcm`, mis. `secrets/firebase-service-account.json` |

File service account diambil dari konsol Firebase: *Project settings → Service
accounts → Generate new private key*. File itu **rahasia**: simpan di
`notification/secrets/` (diabaikan git dan tidak masuk image Docker; di
docker-compose dipasang read-only ke `/app/secrets`). Untuk iOS, unggah kunci
APNs (.p8) di *Project settings → Cloud Messaging* pada konsol Firebase;
backend tidak perlu kunci Apple.

### Menguji push tanpa aplikasi mobile

Browser (Chrome/Edge/Firefox) bisa menerima push FCM, jadi dipakai sebagai
pengganti HP:

1. Konsol Firebase: daftarkan **Web app** (Project settings -> General -> Add app
   -> Web) dan buat **Web Push certificate** (Project settings -> Cloud Messaging).
2. Salin `tools/push-test/config.example.js` menjadi `config.js` (diabaikan git),
   isi `firebaseConfig` dan `vapidKey`.
3. `npm run push:page` lalu buka http://localhost:5510, klik **Izinkan
   notifikasi & ambil token**.
4. Uji Firebase saja: `npm run push:test -- <token>`, notifikasi muncul di laptop.
5. Uji alur penuh: daftarkan token lewat N5 (login sebagai nasabah pemilik
   pengajuan, `platform: "android"`), lalu ubah status pengajuannya sebagai
   STAFF/ADMIN. Mengetuk notifikasi membuka halaman uji dengan `applicationsId`.

Windows: pastikan notifikasi untuk browser aktif (Settings -> System ->
Notifications) dan Focus/Do not disturb mati.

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
   - `sql/03-push-channel.sql` (saluran `PUSH`)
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
| Event terkirim dua kali | Baris `gry_notifications` per `eventId` + saluran mencegah email/push ganda. |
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
`appUsersId`. Alamat email dan token push utuh tidak pernah ditulis ke log
(token hanya 6 karakter terakhir).

## Test

```bash
npm test
```
