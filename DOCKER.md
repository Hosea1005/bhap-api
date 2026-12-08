# Menjalankan dan push BHAP dengan Docker

Berisi gateway, auth, bhap-api, notification, Redis, RabbitMQ, dan Mailpit.
**Oracle tidak ikut**: compose memakai database yang sudah jalan.

## Sebelum mulai

| Yang harus ada | Isinya |
| --- | --- |
| Oracle di port 1521 yang berisi skema proyek | container `bhap`; SQL `11-outbox.sql` dan `notification/sql/01-notifications.sql` sudah dijalankan |
| `auth/secrets.yaml` | user/password database dan Loki (contoh: `secrets.example.yaml`) |
| `auth/src/main/resources/keys/private.pem` dan `public.pem` | kunci JWT |
| `bhap-api/.env`, `notification/.env` | seperti saat dijalankan biasa |

Pastikan container Oracle yang benar yang menyala. Kalau database atau password
salah, **segera hentikan** (`docker compose down`): login gagal berulang bisa
mengunci akun Oracle.

## Jalankan

```powershell
docker compose build
docker compose up -d
docker compose ps
docker compose logs -f auth bhap-api notification
```

Gateway Windows memakai port 8080 juga. Matikan dulu
(`gateway\gateway.cmd stop`) atau pakai port lain:

```powershell
$env:GATEWAY_PORT = '8090'; docker compose up -d
```

| Alamat | Isi |
| --- | --- |
| http://localhost:8080/api/v1/health | cek gateway, bhap-api, dan database |
| http://localhost:15674 | dashboard RabbitMQ (`bhap` / `bhap-dev-password`) |
| http://localhost:8026 | Mailpit, tempat semua email tertangkap |

Jangan menjalankan stack ini bersamaan dengan bhap-api lokal pada database yang
sama: keduanya mengambil event dari tabel outbox yang sama, sehingga email bisa
muncul di Mailpit yang tidak Anda lihat.

Berhenti: `docker compose down` (data upload, Redis, dan RabbitMQ tetap ada).

### Pengaturan lewat environment

| Variabel | Default |
| --- | --- |
| `GATEWAY_PORT` | `8080` |
| `DOCKER_DB_CONNECT_STRING` | `host.docker.internal:1521/FREEPDB1` |
| `DOCKER_SMTP_HOST` / `_PORT` / `_USER` / `_PASSWORD` | Mailpit |
| `RABBITMQ_PASSWORD` | `bhap-dev-password` (ganti di luar laptop) |
| `REGISTRY` / `TAG` | `bhap` / `1.0.0` |

## Push ke registry

`REGISTRY` adalah username Docker Hub atau alamat registry kantor.

```powershell
$env:REGISTRY = 'namaanda'
$env:TAG = '1.0.0'
docker compose build
docker login
docker compose push gateway auth bhap-api notification
```

Buat repository-nya **private**. Naikkan `TAG` setiap rilis supaya versi lama
masih bisa dipakai.

Password, `.env`, dan private key tidak ikut ke dalam image. Semuanya dipasang
saat container dijalankan, jadi di server harus disediakan sendiri.

## Di server

Salin `docker-compose.yml` beserta file rahasia di tabel "Sebelum mulai" (dengan
susunan folder yang sama), lalu:

```bash
export REGISTRY=namaanda TAG=1.0.0
docker login
docker compose pull gateway auth bhap-api notification
docker compose up -d --no-build
```

Sebelum dipakai di produksi: ganti password RabbitMQ, pakai SMTP sungguhan,
pasang HTTPS di depan gateway, dan set `app.cookie-secure: true`.
