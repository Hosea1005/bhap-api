# BHAP API Gateway

Satu pintu masuk untuk web dan mobile. Nginx di Docker.

```
klien ──► gateway :8080 ──┬─ /api/v1/auth/**  ──► auth (Java/Spring)  :3001
                          ├─ /api/v1/users/** ──► auth (Java/Spring)  :3001
                          └─ /api/v1/**       ──► bhap-api (Node)     :3000
```

| Path | Diteruskan ke | Batas per IP |
| --- | --- | --- |
| `POST /api/v1/auth/login`, `/register` | auth | 10/menit (burst 5) |
| `/api/v1/auth/**` lainnya (refresh, logout) | auth | 60/menit |
| `/api/v1/users`, `/api/v1/users/**` (profil, password, admin akun) | auth | 20/detik (burst 40) |
| `/api/v1/**` (termasuk `/docs`, `/health`) | bhap-api | 20/detik (burst 40) |
| `/gateway/health` | dijawab gateway sendiri | – |
| selain itu | 404 JSON | – |

## Menjalankan (dev)

Jalankan **auth** (VS Code, port 3001) dan **bhap-api** (`npm run dev`, port 3000)
seperti biasa, lalu pilih SALAH SATU cara di bawah (keduanya memakai port 8080,
jangan dijalankan bersamaan). Frontend dan mobile memakai
**`http://localhost:8080/api/v1`** sebagai base URL (bukan :3000 / :3001 lagi).

### A. Tanpa Docker: Nginx langsung di Windows

```bat
cd backend\gateway
gateway start      :: pertama kali mengunduh Nginx 1.27.5 dari nginx.org ke .nginx\
gateway status
gateway logs       :: ikuti log akses (JSON, ada traceId)
gateway reload     :: setelah mengubah templates\default.conf.template
gateway stop
```

Dari Git Bash: `./gateway.cmd start`, dst. Semua berkas runtime (biner, konfigurasi
hasil generate, log) ada di `.nginx\` dan di-gitignore.

### B. Docker

```bash
cd backend/gateway
docker compose up -d
docker compose logs -f                        # log akses
docker compose up -d --force-recreate         # setelah mengubah template
docker compose down
```

### Satu konfigurasi untuk keduanya

Aturan gateway hanya ada di **`templates/default.conf.template`**. Docker
mengisinya lewat envsubst bawaan image; `gateway.ps1` mengisinya sendiri (plus
mengganti `/dev/stdout` dengan `logs\access.log`, yang tidak ada di Windows).
Jangan mengedit `.nginx\conf\*` -- ditimpa setiap start/reload.

Cek: `curl http://localhost:8080/gateway/health` (gateway) dan
`curl http://localhost:8080/api/v1/health` (gateway -> bhap-api).

Konfigurasi lewat environment variable (Docker juga membaca `.env` di folder ini):

| Variabel | Default Windows | Default Docker |
| --- | --- | --- |
| `GATEWAY_PORT` | `8080` | `8080` |
| `AUTH_UPSTREAM` | `127.0.0.1:3001` | `host.docker.internal:3001` |
| `API_UPSTREAM` | `127.0.0.1:3000` | `host.docker.internal:3000` |
| `GATEWAY_CORS_ORIGINS` | `http://localhost:5173` | `http://localhost:5173` (compose root: `WEB_ORIGINS`) |
| `GATEWAY_CORS_ORIGINS_REGEX` | dibuat dari `GATEWAY_CORS_ORIGINS` | dibuat dari `GATEWAY_CORS_ORIGINS` |

`GATEWAY_CORS_ORIGINS` adalah origin dipisah koma, sama dengan `CORS_ORIGINS`
bhap-api dan `app.cors-origins` auth. Regex untuk template dibuat otomatis
(`docker-entrypoint.d/15-cors-origins.envsh`, dan padanannya di `gateway.ps1`);
isi `GATEWAY_CORS_ORIGINS_REGEX` hanya bila perlu menimpanya.

Nginx versi Windows cukup untuk dev, tapi menurut nginx.org kurang stabil dan
lebih lambat daripada versi Linux. **Production tetap memakai versi Docker/Linux.**

## Yang dilakukan gateway

- **Routing** seperti tabel di atas.
- **traceId**: `x-trace-id` dari klien dipakai kalau formatnya wajar
  (`[A-Za-z0-9._-]{1,64}`), kalau tidak dibuat baru. Diteruskan ke service, jadi
  log gateway, auth, dan bhap-api untuk satu request memakai traceId yang sama:
  `{app=~"bhap-api|bhap-auth"} |= "<traceId>"` di Grafana, plus
  `docker compose logs | grep <traceId>` untuk log gateway.
- **Rate limit per IP**: lapisan pertama melawan password spraying dan banjir
  request. Service auth tetap punya batas sendiri (5 gagal / 15 menit per email).
  Preflight CORS (`OPTIONS`) tidak dihitung.
- **Error buatan gateway berbentuk JSON yang sama** dengan kedua service, membawa
  `traceId` dan header CORS supaya bisa dibaca frontend:
  `429 RATE_LIMITED`, `503 SERVICE_UNAVAILABLE` (service mati), `413 FILE_TOO_LARGE`, `404 NOT_FOUND`.
- **Header `X-Forwarded-*`**: kedua service melihat IP asli klien
  (Node: `trust proxy`, Spring: `server.forward-headers-strategy: native`).

## Yang sengaja TIDAK dilakukan gateway

- **Verifikasi JWT.** bhap-api memverifikasi sendiri (RS256, public key service
  auth) dan membaca ulang user dari database. Dua tempat verifikasi = dua tempat
  salah konfigurasi.
- **CORS untuk respons normal.** Tetap urusan masing-masing service; kalau gateway
  ikut menambah header, header-nya dobel dan browser menolak.
- **HTTPS.** Untuk production, pasang TLS di sini (atau di load balancer di depannya)
  dan set `app.cookie-secure: true` di service auth.

## Token: siapa menerbitkan, siapa memverifikasi

- **auth (Java)** menerbitkan access token RS256 (`iss=bhap-auth`, `aud=bhap-business`,
  `sub`=id user, `role`) dengan `keys/private.pem`, dan refresh token acak di Redis.
- **bhap-api (Node)** hanya memverifikasi dengan `keys/public.pem`
  (`JWT_PUBLIC_KEY_PATH` di `.env`). Node tidak lagi punya endpoint `/auth/*`.

## Log ke Grafana

Gateway Windows (`gateway.cmd`) menulis log ke `.nginx\logs\`. Grafana Alloy di
Docker membacanya dan mengirim ke Loki dengan label `app="bhap-gateway"`
(`log="access"` atau `log="error"`).

```bash
cp .env.example .env     # isi LOKI_* (sama dengan bhap-api/.env)
docker compose -f docker-compose.logs.yml up -d
```

Container menyala sendiri setelah Docker restart. Status pengiriman:
http://127.0.0.1:12345 (UI Alloy). Query string tidak ikut dicatat.

Gateway versi Docker (`docker compose up`) menulis ke stdout, jadi **belum**
terkirim oleh konfigurasi ini.
