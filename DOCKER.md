# Menjalankan dan push BHAP dengan Docker

Berisi gateway, auth, bhap-api, notification, Redis, RabbitMQ, dan Mailpit.
Oracle ikut hanya bila profil `db` aktif (mesin baru, lihat bagian berikut).
Tanpa profil itu compose memakai database yang sudah jalan.

## Mac mini (atau Linux) dari nol

Satu skrip menyiapkan semuanya, termasuk Oracle di dalam compose:
`scripts/setup.sh`. Image Oracle tersedia untuk Apple Silicon (arm64) dan Intel.

### 1. Pasang aplikasi

| Aplikasi | Cara |
| --- | --- |
| Docker Desktop for Mac | https://www.docker.com/products/docker-desktop/ (pilih *Apple Silicon* atau *Intel* sesuai chip). Buka sekali, tunggu *Engine running* |
| Git | Terminal: `xcode-select --install` |
| Akses GitHub (repo private) | GitHub CLI: pasang Homebrew dari https://brew.sh, lalu `brew install gh` dan `gh auth login` |

Docker Desktop → **Settings → Resources**: Memory minimal **8 GB**, Disk minimal
**40 GB**. Oracle, Java, dan dua service Node berjalan bersamaan.

### 2. Ambil kode

```bash
gh repo clone Hosea1005/bhap-api ~/bhap-backend
cd ~/bhap-backend
git checkout <nama-branch>        # branch yang berisi scripts/setup.sh
```

### 3. File rahasia (pilih satu)

**A. Mulai baru (disarankan untuk mesin baru).** Tidak perlu menyalin apa pun.
Skrip membuat `bhap-api/.env`, `notification/.env`, `auth/secrets.yaml`, password
database, kunci enkripsi, dan kunci JWT. Opsional sebelum menjalankan skrip:

- Push FCM dan pengumuman Firestore: salin JSON service account Firebase ke
  `notification/secrets/` (lewat AirDrop atau flashdisk, jangan lewat chat/git).
  Skrip memakainya otomatis.

Sesudah skrip selesai, isi kunci layanan luar yang dipakai (mis. `GEMINI_API_KEY`
di `bhap-api/.env`, SMTP sungguhan di `notification/.env`), lalu
`docker compose up -d`.

**B. Pakai rahasia dari laptop lama.** Salin **ketiganya** (skrip menolak bila
hanya sebagian) dengan susunan folder yang sama:
`bhap-api/.env`, `notification/.env`, `auth/secrets.yaml`, ditambah
`auth/src/main/resources/keys/private.pem` dan isi `notification/secrets/`.
Alamat database, RabbitMQ, dan SMTP di dalamnya ditimpa compose, jadi tidak
perlu diubah. Database di Mac tetap baru; data laptop lama tidak ikut pindah.

### 4. Jalankan

```bash
bash scripts/setup.sh
```

Pertama kali sekitar 10-15 menit: unduh image (Oracle sekitar 1,5 GB), membuat
database, menjalankan semua SQL (termasuk 50.000 data uji), lalu build. Skrip
berhenti dengan pesan yang jelas bila ada yang kurang. Isi rahasia tidak
pernah dicetak; log SQL ada di `setup-db.log`.

Selesai bila tampil **Selesai.** dengan login `andi@example.com` berhasil:

| Alamat | Isi |
| --- | --- |
| http://localhost:8080/api/v1 | API lewat gateway (`baseUrl` Postman) |
| http://localhost:8080/api/v1/health | cek gateway, bhap-api, database |
| http://localhost:8026 | Mailpit |
| http://localhost:15674 | RabbitMQ (`bhap` / `bhap-dev-password`) |
| `localhost:1521/FREEPDB1` | Oracle untuk SQL Developer/VS Code (user dan password di `bhap-api/.env`) |

Akun contoh: `admin@example.com`, `staff1@example.com`, `andi@example.com`,
password `rahasia123`.

Dari HP/laptop lain di jaringan yang sama: `http://<IP Mac>:8080/api/v1`
(IP di **System Settings → Network**). Web dari origin selain
`http://localhost:5173` perlu didaftarkan di `WEB_ORIGINS` (`.env` root, lihat
[.env.example](.env.example)).

### 5. Sehari-hari

```bash
docker compose up -d                  # menyalakan (Docker Desktop harus jalan)
docker compose down                   # mematikan; data tetap ada
docker compose logs -f auth bhap-api  # melihat log
git pull && docker compose up -d --build   # memperbarui kode
bash scripts/run-sql.sh bhap-api/sql/20-contoh.sql   # SQL migrasi baru
```

`bash scripts/setup.sh` boleh diulang kapan saja: SQL hanya dijalankan bila
database masih kosong, jadi data tidak terhapus.

Supaya selalu siap: Docker Desktop → Settings → General → *Start Docker Desktop
when you sign in*, dan System Settings → Energy → *Prevent automatic sleeping*.

### Bila ada masalah

| Gejala | Penyebab dan solusi |
| --- | --- |
| `Docker Desktop belum menyala` | Buka aplikasi Docker, tunggu *Engine running* |
| `port is already allocated` (8080) | Isi `GATEWAY_PORT=8090` di `.env` root, ulangi skrip |
| Oracle `unhealthy` | `docker compose logs oracle`. Volume lama dengan password lain: `docker compose down` lalu `docker volume rm bhap-app_oradata` (**menghapus database**) |
| `SQL gagal: skema belum lengkap` | Skrip menampilkan error beserta nama filenya. Kirim baris itu ke tim backend |
| `Skema database belum lengkap` | Setup sebelumnya terhenti di tengah SQL. Data contoh saja: `docker compose down -v` lalu ulangi skrip |
| `Login gagal (HTTP 500)` | Jalankan perintah `docker compose logs auth` yang ditampilkan skrip, kirim hasilnya |
| Auth gagal start: `private.pem (Permission denied)` (Linux) | Setup lama. `sudo chown $USER: auth/src/main/resources/keys/*.pem && chmod 644 auth/src/main/resources/keys/*.pem`, lalu `docker compose up -d auth` |
| Submit pengajuan gagal (error `ORA-` di `docker compose logs bhap-api`) | Kolom data nasabah belum dienkripsi (setup lama). Jalankan lagi `bash scripts/setup.sh`: langkah *db:encrypt-pii* otomatis, data tidak terhapus |
| Mulai ulang dari nol | `docker compose down -v` (**menghapus database, upload, Redis, RabbitMQ**), lalu `bash scripts/setup.sh` |

## Akses publik gratis (Tailscale Funnel)

Funnel memberi alamat HTTPS publik yang tetap, mis.
`https://mac-mini.tail1234.ts.net`, tanpa domain, tanpa membuka port router,
dan tetap jalan di balik CGNAT. Gratis, dengan batas bandwidth yang tidak
diumumkan (cukup untuk tim dev dan tester).

```
HP / web ──HTTPS──> Tailscale ──> tailscaled (di Mac) ──> localhost:8080 (gateway) ──> auth / bhap-api
```

### 1. Amankan backend dulu (wajib)

Tambahkan ke `.env` root di Mac:

```bash
GATEWAY_BIND=127.0.0.1          # port 8080 hanya dari Mac ini; akses luar lewat Funnel
GATEWAY_TRUSTED_PROXY=0.0.0.0/0 # IP asli klien dari X-Forwarded-For (rate limit per orang)
AUTH_COOKIE_SECURE=true         # cookie refresh token hanya lewat HTTPS
AUTH_COOKIE_SAMESITE=None       # web di origin lain tetap bisa refresh lewat cookie
```

`GATEWAY_TRUSTED_PROXY=0.0.0.0/0` hanya aman bersama `GATEWAY_BIND=127.0.0.1`.
Tanpa itu, siapa pun di Wi-Fi yang sama bisa memalsukan IP untuk lolos dari
rate limit.

```bash
docker compose up -d --build gateway auth bhap-api
```

Ganti password akun contoh (`rahasia123` diketahui semua orang yang membaca
repo). Password diminta lewat prompt:

```bash
bash scripts/set-password.sh admin@example.com staff1@example.com staff2@example.com
```

Akun nasabah contoh (`andi@`, `siti@`, ...) boleh dibiarkan untuk tester, atau
diganti juga dengan cara yang sama.

### 2. Pasang dan nyalakan Funnel

1. Unduh Tailscale versi **Standalone** dari https://tailscale.com/download/mac,
   buka, lalu login (akun Google/GitHub, gratis).
2. Menu bar Tailscale → **Settings** → **Install CLI** (supaya perintah
   `tailscale` ada di Terminal).
3. Buka https://login.tailscale.com/admin/dns → **Enable HTTPS**.
4. Terminal:

   ```bash
   tailscale funnel --bg 8080
   ```

   Pertama kali muncul tautan untuk mengizinkan Funnel di tailnet: buka,
   setujui, ulangi perintahnya. Hasilnya alamat seperti
   `https://mac-mini.tail1234.ts.net`. `--bg` membuat Funnel tetap aktif
   sesudah Mac restart.

### 3. Cek

1. Dari HP dengan **data seluler** (bukan Wi-Fi rumah):
   `https://<alamat-funnel>/api/v1/health` harus menjawab JSON.
2. IP asli terbaca gateway:

   ```bash
   docker compose logs gateway --tail 3
   ```

   `remoteAddr` harus IP publik HP, bukan `192.168.65.x`/`172.x.x.x`. Kalau
   masih alamat internal, Funnel tidak mengirim `X-Forwarded-For`: semua
   pengguna berbagi kuota login (10/menit). Laporkan ke tim backend.

### 4. Bagikan ke tim

- `baseUrl`: `https://<alamat-funnel>/api/v1` (Postman, APK, web).
- Web yang memakai cookie refresh token: `fetch(..., { credentials: 'include' })`.
  Origin web selain `http://localhost:5173` didaftarkan di `.env` root, lalu
  `docker compose up -d`:

  ```bash
  WEB_ORIGINS=http://localhost:5173,https://web-tim.example.com
  ```

  Satu nilai ini dipakai auth, bhap-api, dan gateway (regex gateway dibuat
  otomatis).

- Mobile (React Native) tidak butuh CORS.

### Sehari-hari

```bash
tailscale funnel status   # alamat dan status
tailscale funnel reset    # mematikan akses publik
tailscale funnel --bg 8080   # menyalakan lagi
```

Selama Funnel aktif: jangan isi data nasabah asli, dan Mac harus menyala
(System Settings → Energy → *Prevent automatic sleeping*). Akses dari jaringan
lokal lewat `http://<IP Mac>:8080` tidak lagi bisa karena `GATEWAY_BIND`;
pakai alamat Funnel.

## Laptop dengan Oracle sendiri (Windows): sebelum mulai

Tanpa `.env` root (tanpa profil `db`), compose memakai Oracle yang sudah jalan di laptop.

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

### Server cloud (mis. AWS EC2) dan CORS

Web yang dibuka dari domain/IP lain akan kena **CORS error** sampai origin-nya
didaftarkan. Di `.env` root server:

```bash
WEB_ORIGINS=https://web.example.com          # origin web persis, dipisah koma
AUTH_COOKIE_SECURE=true                      # bila API lewat HTTPS
AUTH_COOKIE_SAMESITE=None                    # bila web dan API beda situs
```

Atau sekalian saat setup:
`WEB_ORIGINS=https://web.example.com AUTH_COOKIE_SECURE=true AUTH_COOKIE_SAMESITE=None bash scripts/setup.sh`.
Skrip memvalidasi nilainya dan di akhir menguji preflight CORS ke auth dan bhap-api.

Lalu `docker compose up -d` (**bukan** `restart`, yang tidak membaca ulang `.env`).
Cek:

```bash
docker compose logs bhap-api | grep -i "origin"   # daftar yang diizinkan dan yang ditolak
curl -i -X OPTIONS http://localhost:8080/api/v1/auth/login \
  -H "Origin: https://web.example.com" -H "Access-Control-Request-Method: POST"
```

Yang juga terlihat seperti CORS error di browser:

| Gejala | Penyebab |
| --- | --- |
| Web HTTPS memanggil `http://<ip>:8080` | Mixed content: browser memblokir. Pasang HTTPS di depan gateway (ALB, Caddy, Nginx + Let's Encrypt) |
| Login berhasil tapi refresh selalu gagal | Web dan API beda situs: perlu `AUTH_COOKIE_SECURE=true` dan `AUTH_COOKIE_SAMESITE=None` lewat HTTPS |
| CORS error disertai status 502/503 | auth atau bhap-api mati; cek `docker compose ps` dan `docker compose logs auth bhap-api` |
| Request menggantung lalu gagal | Security Group EC2 belum membuka port gateway (8080 atau 443) |
