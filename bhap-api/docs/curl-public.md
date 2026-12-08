# curl lewat IP public

55 endpoint BHAP API, dipanggil dari luar jaringan server.
Ganti `IP_PUBLIK` dengan alamat IP public server.

## Baca dulu: keamanan

Lewat `http://` tidak ada enkripsi: password, token, KTP, dan slip gaji bisa
disadap di jalan. Pakai hanya untuk uji coba dengan data palsu. Sebelum port
dibuka:

- **Ganti password akun seed.** Jangan biarkan `rahasia123` di server yang
  bisa diakses dari internet, terutama akun ADMIN dan STAFF.
- **Jangan buka port 1521.** `docker-compose.yml` memetakan Oracle ke semua
  antarmuka, jadi pastikan firewall atau security group tidak meneruskannya.
- **Set `NODE_ENV=production`** di `.env` supaya Swagger (`/api/v1/docs/`)
  tidak ikut terbuka.
- Untuk data sungguhan, pasang HTTPS (reverse proxy seperti Caddy atau Nginx
  dengan domain) lalu ganti `BASE` menjadi `https://...`.

## Menyiapkan server

1. `.env`: `HOST=0.0.0.0` dan `PORT=3000`, lalu jalankan `npm start`.
2. Buka port 3000 di firewall. Windows, PowerShell sebagai Administrator:

   ```powershell
   New-NetFirewallRule -DisplayName "BHAP API 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
   ```

   Di VPS Linux: `sudo ufw allow 3000/tcp`. Di cloud, tambahkan juga aturan
   inbound di security group.
3. Kalau server ada di belakang router rumah atau kantor, atur *port
   forwarding* port 3000 ke IP lokal komputer server.
4. Cari IP public, dijalankan di komputer server:
   `curl https://api.ipify.org`.

Kalau IP yang muncul berbeda dari IP WAN di halaman router, kemungkinan ISP
memakai CGNAT dan port forwarding tidak akan jalan. Pakai VPS atau layanan
tunnel.

## Variabel

Git Bash, WSL, Linux, atau macOS:

```bash
BASE=http://IP_PUBLIK:8080/api/v1
```

Di PowerShell tulis `curl.exe`, bukan `curl`, dan variabelnya
`$BASE = "http://IP_PUBLIK:8080/api/v1"`. Perintah multi-baris di bawah
memakai gaya bash.

## Cek koneksi

Jalankan dari jaringan lain (misalnya hotspot HP), karena banyak router tidak
bisa mengakses IP public-nya sendiri dari dalam.

```bash
curl -i --connect-timeout 10 "$BASE/health"
```

| Hasil | Artinya |
| --- | --- |
| `200` | API dan database hidup |
| `503` | API terjangkau, database mati |
| `Connection refused` | server tidak berjalan atau port salah |
| `Connection timed out` | tertahan firewall, security group, atau port forwarding |

## Token

```bash
RESPONSE=$(curl -s -X POST "$BASE/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"andi@example.com","password":"GANTI_PASSWORD"}')

TOKEN=$(echo "$RESPONSE" | grep -o '"accessToken":"[^"]*' | cut -d'"' -f4)
REFRESH=$(echo "$RESPONSE" | grep -o '"refreshToken":"[^"]*' | cut -d'"' -f4)
echo "$TOKEN"
```

`$TOKEN` mengikuti akun yang login. Endpoint berperan STAFF atau ADMIN perlu
login ulang dengan akun berperan tersebut. Login dibatasi 5 percobaan per email
tiap 15 menit.

## Health

### 1. `GET /health`

Peran: publik. Tidak perlu token. 503 kalau database mati.

```bash
curl "$BASE/health"
```


## Auth

### 2. `POST /auth/register`

Peran: publik. Selalu membuat NASABAH; role tidak diterima dari body.

```bash
curl -X POST "$BASE/auth/register" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Andi Pratama","email":"andi@example.com","password":"rahasia123","phone":"081200000001"}'
```

### 3. `POST /auth/login`

Peran: publik. Simpan accessToken dari response ke $TOKEN.

```bash
curl -X POST "$BASE/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"andi@example.com","password":"rahasia123"}'
```

### 4. `POST /auth/refresh`

Peran: publik. Web boleh mengandalkan cookie; mobile kirim di body.

```bash
curl -X POST "$BASE/auth/refresh" \
  -H 'Content-Type: application/json' \
  -d "{\"refreshToken\":\"$REFRESH\"}"
```

### 5. `POST /auth/logout`

Peran: semua. 204 tanpa body.

```bash
curl -X POST "$BASE/auth/logout" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{}'
```


## Users

Dilayani service **auth** (Java) lewat gateway; path dan bentuk response tidak berubah.

### 6. `GET /users/me`

Peran: semua.

```bash
curl "$BASE/users/me" \
  -H "Authorization: Bearer $TOKEN"
```

### 7. `PATCH /users/me`

Peran: semua. Hanya name dan phone.

```bash
curl -X PATCH "$BASE/users/me" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Andi Pratama Jr","phone":"081200000002"}'
```

### 8. `PATCH /users/me/password`

Peran: semua. Password lama tetap wajib.

```bash
curl -X PATCH "$BASE/users/me/password" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"currentPassword":"rahasia123","newPassword":"rahasia456"}'
```

### 9. `GET /users`

Peran: ADMIN.

```bash
curl "$BASE/users?role=NASABAH&isActive=true&q=andi&page=1&pageSize=20" \
  -H "Authorization: Bearer $TOKEN"
```

### 10. `PATCH /users/:id/status`

Peran: ADMIN. ADMIN tidak bisa menonaktifkan dirinya sendiri.

```bash
curl -X PATCH "$BASE/users/1/status" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"isActive":false}'
```


### 11. `POST /users`

Peran: ADMIN. Membuat akun dengan peran apa pun, termasuk STAFF.

```bash
curl -X POST "$BASE/users" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Staf Baru","email":"staf3@example.com","password":"rahasia123","role":"STAFF"}'
```

### 12. `PATCH /users/:id/role`

Peran: ADMIN. Berlaku pada request berikutnya. Peran sendiri tidak bisa diubah,
dan nasabah yang sudah punya pengajuan ditolak.

```bash
curl -X PATCH "$BASE/users/2/role" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"role":"STAFF"}'
```

## Developers

### 13. `GET /developers`

Peran: STAFF, ADMIN. Tidak publik.

```bash
curl "$BASE/developers?page=1&pageSize=20" \
  -H "Authorization: Bearer $TOKEN"
```

### 14. `GET /developers/:id`

Peran: STAFF, ADMIN.

```bash
curl "$BASE/developers/1" \
  -H "Authorization: Bearer $TOKEN"
```

### 15. `POST /developers`

Peran: ADMIN. Hanya tiga field; tidak ada email/address.

```bash
curl -X POST "$BASE/developers" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"PT Griya Sejahtera","contactPerson":"Budi","phone":"0215550001"}'
```

### 16. `PATCH /developers/:id`

Peran: ADMIN.

```bash
curl -X PATCH "$BASE/developers/1" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"contactPerson":"Budi Santoso","isActive":true}'
```


## Rates

### 17. `GET /rates`

Peran: publik. Default hanya yang aktif; includeInactive=true butuh token ADMIN.

```bash
curl "$BASE/rates?includeInactive=false&page=1"
```

### 18. `GET /rates/:id`

Peran: publik.

```bash
curl "$BASE/rates/1"
```

### 19. `POST /rates`

Peran: ADMIN.

```bash
curl -X POST "$BASE/rates" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"rateName":"KPR Fixed 5 Tahun","interestRate":7.25,"minTenorMonths":12,"maxTenorMonths":240,"effectiveDate":"2026-01-01"}'
```

### 20. `PATCH /rates/:id`

Peran: ADMIN. Tidak mengubah pengajuan berjalan; sudah di-snapshot.

```bash
curl -X PATCH "$BASE/rates/1" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"interestRate":7.5,"isActive":true}'
```


## Properties

### 21. `GET /properties`

Peran: publik. status=ALL atau INACTIVE butuh token ADMIN.

```bash
curl "$BASE/properties?city=Bekasi&minPrice=300000000&maxPrice=800000000&status=AVAILABLE&q=harmoni&page=1&pageSize=20"
```

### 22. `GET /properties/:id`

Peran: publik. Termasuk description, developer, dan images.

```bash
curl "$BASE/properties/1"
```

### 23. `POST /properties`

Peran: ADMIN. Tidak ada bedrooms/landArea di schema.

```bash
curl -X POST "$BASE/properties" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"developersId":1,"name":"Cluster Harmoni Tipe 36","price":450000000,"address":"Jl. Harmoni No. 1","city":"Bekasi","province":"Jawa Barat","description":"Rumah dua lantai siap huni."}'
```

### 24. `PATCH /properties/:id`

Peran: ADMIN.

```bash
curl -X PATCH "$BASE/properties/1" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"price":460000000}'
```

### 25. `PATCH /properties/:id/status`

Peran: ADMIN.

```bash
curl -X PATCH "$BASE/properties/1/status" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"status":"SOLD"}'
```

### 26. `GET /properties/:id/images`

Peran: publik.

```bash
curl "$BASE/properties/1/images"
```


### 27. `DELETE /properties/:id`

Peran: ADMIN. Ditolak (422) selama ada pengajuan aktif. Properti yang punya
riwayat dijadikan INACTIVE (`deleted: false`); yang belum pernah dipakai
benar-benar dihapus (`deleted: true`).

```bash
curl -X DELETE "$BASE/properties/1" \
  -H "Authorization: Bearer $TOKEN"
```

## Foto properti

### 28. `GET /properties/:id/images/:imageId/file`

Peran: publik. Berkas foto; path ini yang muncul di `url` dan `primaryImageUrl`.

```bash
curl "$BASE/properties/1/images/1/file" -o foto.jpg
```

### 29. `POST /properties/:id/images`

Peran: ADMIN. multipart; maks 5 MB; JPG/PNG, diperiksa dari isi berkas.

```bash
curl -X POST "$BASE/properties/1/images" \
  -H "Authorization: Bearer $TOKEN" \
  -F 'file=@./contoh.jpg' \
  -F 'isPrimary=true' \
  -F 'sortOrder=0'
```

### 30. `PATCH /properties/:id/images/:imageId/primary`

Peran: ADMIN. Foto utama lama diturunkan dalam transaksi yang sama.

```bash
curl -X PATCH "$BASE/properties/1/images/1/primary" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

### 31. `DELETE /properties/:id/images/:imageId`

Peran: ADMIN. Foto utama ditolak; tetapkan yang lain dulu.

```bash
curl -X DELETE "$BASE/properties/1/images/1" \
  -H "Authorization: Bearer $TOKEN"
```


## Simulations

### 32. `POST /simulations/installment`

Peran: publik. Tidak menyentuh database.

```bash
curl -X POST "$BASE/simulations/installment" \
  -H 'Content-Type: application/json' \
  -d '{"propertyPrice":450000000,"dpPercentage":20,"tenorMonths":180,"ratesId":1}'
```

### 33. `POST /simulations/affordability`

Peran: publik. Batas DSR sama dengan yang dipakai scoring.

```bash
curl -X POST "$BASE/simulations/affordability" \
  -H 'Content-Type: application/json' \
  -d '{"monthlyIncome":12000000,"existingInstallment":1000000,"tenorMonths":180,"ratesId":1,"dpPercentage":20}'
```

### 34. `POST /simulations`

Peran: NASABAH. Server menghitung ulang, tidak percaya angka klien.

```bash
curl -X POST "$BASE/simulations" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"simulationType":"INSTALLMENT","propertiesId":1,"propertyPrice":450000000,"dpPercentage":20,"tenorMonths":180,"ratesId":1}'
```

### 35. `GET /simulations`

Peran: NASABAH. Hanya milik pemanggil.

```bash
curl "$BASE/simulations?simulationType=INSTALLMENT&page=1" \
  -H "Authorization: Bearer $TOKEN"
```

### 36. `DELETE /simulations/:id`

Peran: NASABAH.

```bash
curl -X DELETE "$BASE/simulations/1" \
  -H "Authorization: Bearer $TOKEN"
```


## Applications

### 37. `POST /applications`

Peran: NASABAH. loanAmount dan snapshot dihitung server.

```bash
curl -X POST "$BASE/applications" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"propertiesId":1,"ratesId":1,"tenorMonths":180,"dpPercentage":20,"monthlyIncome":12000000,"existingInstallment":1000000,"birthDate":"1992-03-14","employmentStatus":"KARYAWAN_TETAP","employmentDurationMonths":72}'
```

### 38. `GET /applications`

Peran: NASABAH, STAFF, ADMIN. NASABAH otomatis dibatasi miliknya sendiri.

```bash
curl "$BASE/applications?status=UNDER_REVIEW&city=Bekasi&from=2026-01-01&to=2026-12-31&page=1" \
  -H "Authorization: Bearer $TOKEN"
```

### 39. `GET /applications/:id`

Peran: pemilik, STAFF, ADMIN. Bukan milik sendiri -> 404, bukan 403. Dengan token STAFF, response
memuat data KTP/NPWP pemohon di `applicant.identity`.

```bash
curl "$BASE/applications/1" \
  -H "Authorization: Bearer $TOKEN"
```

### 40. `GET /applications/:id/timeline`

Peran: pemilik, STAFF, ADMIN. Isi gry_status_history urut waktu.

```bash
curl "$BASE/applications/1/timeline" \
  -H "Authorization: Bearer $TOKEN"
```


## Dokumen

### 41. `POST /applications/:id/documents`

Peran: pemilik. docType hanya KTP, NPWP, SLIP_GAJI.

```bash
curl -X POST "$BASE/applications/1/documents" \
  -H "Authorization: Bearer $TOKEN" \
  -F 'file=@./ktp.jpg' \
  -F 'docType=KTP'
```

### 42. `GET /applications/:id/documents`

Peran: pemilik, STAFF. file_url sengaja tidak dikirim.

```bash
curl "$BASE/applications/1/documents" \
  -H "Authorization: Bearer $TOKEN"
```

### 43. `GET /applications/:id/documents/:docId/file`

Peran: pemilik, STAFF. Satu-satunya jalan keluar berkas.

```bash
curl -X GET "$BASE/applications/1/documents/1/file" \
  -H "Authorization: Bearer $TOKEN" \
  -o berkas-terunduh.jpg
```

### 44. `PATCH /applications/:id/documents/:docId/verify`

Peran: STAFF. Hanya saat DOCUMENT_VERIFICATION. REJECTED wajib menyertakan
rejectionReason.

```bash
curl -X PATCH "$BASE/applications/1/documents/1/verify" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"verificationStatus":"VERIFIED"}'
```

### 45. `POST /applications/:id/documents/:docId/assist` (opsional, pasca-Sprint 1)

Peran: STAFF. Saran AI: ekstrak field dokumen & bandingkan dengan data
pengajuan. Data KTP/NPWP yang terbaca disimpan ke profil pemohon (butuh
sql/08-identitas-user.sql). Tidak pernah mengubah verification_status -- itu tetap lewat
endpoint verify di atas. Butuh `GEMINI_API_KEY` di `.env`; tanpa itu membalas
`503 AI_UNAVAILABLE` dan alur verifikasi manual tetap jalan seperti biasa.

```bash
curl -X POST "$BASE/applications/1/documents/1/assist" \
  -H "Authorization: Bearer $TOKEN"
```


## Credit scoring

### 46. `POST /applications/:id/score`

Peran: STAFF. Hitung ulang; skor pertama sudah dibuat otomatis saat dokumen
terakhir diverifikasi. 409 kalau dokumen belum lengkap atau status bukan
CREDIT_SCORING / UNDER_REVIEW.

```bash
curl -X POST "$BASE/applications/1/score" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

### 47. `GET /applications/:id/score`

Peran: pemilik, STAFF. riskTier, bukan riskLevel.

```bash
curl "$BASE/applications/1/score" \
  -H "Authorization: Bearer $TOKEN"
```

### 48. `GET /applications/:id/score/explain` (opsional, pasca-Sprint 1)

Peran: pemilik, STAFF -- visibilitas sama persis dengan GET score di atas.
Menerjemahkan breakdown skor TERAKHIR jadi narasi Bahasa Indonesia, tidak
menghitung ulang apa pun. 404 kalau pengajuan belum punya skor sama sekali.
Butuh `GEMINI_API_KEY`; tanpa itu membalas `503 AI_UNAVAILABLE`.

```bash
curl "$BASE/applications/1/score/explain" \
  -H "Authorization: Bearer $TOKEN"
```


## Keputusan

### 49. `POST /applications/:id/decision`

Peran: STAFF. APPROVE / REJECT / REQUEST_REVISION.

```bash
curl -X POST "$BASE/applications/1/decision" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"action":"APPROVE","notes":"Skor 76 (MEDIUM), rasio cicilan di bawah batas."}'
```

### 50. `POST /applications/:id/decision/draft-notes` (opsional, pasca-Sprint 1)

Peran: STAFF. Draft teks untuk field `notes` endpoint decision di atas, berdasar
skor yang sudah ada. Tidak memanggil endpoint decision dan tidak menulis apa pun --
staf tetap yang membaca, mengedit, dan mengirim keputusannya sendiri. Butuh
`GEMINI_API_KEY`; tanpa itu membalas `503 AI_UNAVAILABLE`.

```bash
curl -X POST "$BASE/applications/1/decision/draft-notes" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"action":"APPROVE"}'
```


## Kepatuhan: Dukcapil & biro kredit (opsional, pasca-Sprint 1)

NIK dikirim lewat body, bukan kolom tersimpan (tabel pengajuan/akun memang
tidak punya kolom NIK). Keduanya cuma memberi **saran** -- tidak menulis apa
pun ke database. Butuh `EKYC_API_KEY`/`SLIK_OJK_API_KEY` (vendor asli)
atau `EKYC_PROVIDER=mock`/`SLIK_OJK_PROVIDER=mock` (dummy ~3 detik,
lihat README); tanpa salah satunya membalas `503
IDENTITY_VERIFICATION_UNAVAILABLE` / `503 CREDIT_BUREAU_UNAVAILABLE`.

### 51. `POST /applications/:id/identity-check`

Peran: STAFF. Verifikasi NIK ke Dukcapil & bandingkan nama/tanggal lahir
dengan data pengajuan.

```bash
curl -X POST "$BASE/applications/1/identity-check" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"nik":"3171234567890001"}'
```

### 52. `POST /applications/:id/credit-bureau-check`

Peran: STAFF. Cek riwayat kredit ke biro kredit berlisensi; BUKAN akses
langsung SLIK OJK (lihat README).

```bash
curl -X POST "$BASE/applications/1/credit-bureau-check" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"nik":"3171234567890001"}'
```


## Dashboard

### 53. `GET /dashboard/summary`

Peran: STAFF, ADMIN. approvalRate bisa null; itu bukan nol. Tambahkan
`?from=YYYY-MM-DD&to=YYYY-MM-DD` untuk satu periode (berdasarkan tanggal
pengajuan dikirim). Tanpa keduanya: seluruh waktu.

```bash
curl "$BASE/dashboard/summary" \
  -H "Authorization: Bearer $TOKEN"
```

### 54. `GET /dashboard/by-city`

Peran: STAFF, ADMIN. Isi view gry_lap_ringkasan.

```bash
curl "$BASE/dashboard/by-city" \
  -H "Authorization: Bearer $TOKEN"
```

### 55. `GET /dashboard/pipeline`

Peran: STAFF, ADMIN.

```bash
curl "$BASE/dashboard/pipeline" \
  -H "Authorization: Bearer $TOKEN"
```
