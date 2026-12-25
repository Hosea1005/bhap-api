#!/usr/bin/env bash
# =============================================================================
# scripts/setup.sh -- Menyiapkan dan menjalankan seluruh backend BHAP dengan
# Docker di mesin baru (Mac mini Apple Silicon/Intel, atau Linux).
#
#   ./scripts/setup.sh
#
# Yang dikerjakan (aman dijalankan berkali-kali):
#   1. Memeriksa Docker.
#   2. Memakai file rahasia yang disalin dari laptop lama, ATAU membuat baru bila
#      belum ada sama sekali: bhap-api/.env, notification/.env,
#      auth/secrets.yaml, dan kunci JWT.
#   3. Menulis .env di root (profil "db": Oracle ikut di compose), termasuk
#      WEB_ORIGINS dan AUTH_COOKIE_* bila diberikan saat menjalankan skrip.
#   4. Menyalakan Oracle dan menunggu siap (pertama kali 3-5 menit).
#   5. HANYA bila database masih kosong: membuat user aplikasi, menjalankan
#      semua SQL sesuai urutan, dan memasang password akun contoh (rahasia123).
#   6. Build image, menyalakan semua service, lalu cek health dan login.
#
# Isi file rahasia tidak pernah dicetak. Log SQL: setup-db.log (diabaikan git).
# Panduan lengkap: DOCKER.md, bagian "Mac mini dari nol".
# =============================================================================
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT_DIR=$(pwd -W 2>/dev/null || pwd) # pwd -W: Git Bash di Windows (untuk uji)
export MSYS_NO_PATHCONV=1              # Git Bash: jangan ubah /nolog, /bhap/...

NODE_IMAGE=node:24-alpine
SEED_PASSWORD=rahasia123
KEYS_DIR=auth/src/main/resources/keys
ENV_API=bhap-api/.env
ENV_NOTIF=notification/.env
AUTH_SECRETS=auth/secrets.yaml
DB_LOG=setup-db.log

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '\033[1;33m    ! %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mGagal: %s\033[0m\n' "$*" >&2; exit 1; }

# get_env FILE KEY -> nilai (tanpa tanda kutip pembungkus)
get_env() {
  [ -f "$1" ] || return 0
  awk -v k="$2" 'index($0, k "=") == 1 { v = substr($0, length(k) + 2) } END { print v }' "$1" |
    tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

# set_env FILE KEY VALUE: ganti baris KEY=..., atau tambahkan di akhir.
set_env() {
  KEY="$2" VALUE="$3" awk '
    BEGIN { k = ENVIRON["KEY"]; v = ENVIRON["VALUE"]; done = 0 }
    index($0, k "=") == 1 { if (!done) print k "=" v; done = 1; next }
    { print }
    END { if (!done) print k "=" v }' "$1" >"$1.tmp" && mv "$1.tmp" "$1"
}

# get_yaml_value FILE KEY -> nilai "key: value" pertama (cukup untuk secrets.yaml).
get_yaml_value() {
  awk -v k="$2" '$1 == k ":" { sub(/^[^:]*:[ \t]*/, ""); print; exit }' "$1" |
    tr -d '\r' | sed -e 's/[ \t]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

strip_cr() { [ -f "$1" ] && tr -d '\r' <"$1" >"$1.tmp" && mv "$1.tmp" "$1" || true; }

# sqlplus di container oracle; perintah lewat stdin supaya password tidak
# muncul di daftar proses. NLS_LANG UTF-8: tanpa itu sqlplus memakai ASCII dan
# huruf/simbol non-ASCII di data seed (–, ·, é) tersimpan sebagai "?".
sqlplus_oracle() { docker compose exec -T -e NLS_LANG=AMERICAN_AMERICA.AL32UTF8 oracle sqlplus -s -L /nolog; }

# Satu objek per file migrasi: kalau ada yang kurang, file itu gagal atau tidak
# pernah jalan. TABEL = tabelnya ada; TABEL.KOLOM = kolomnya ada.
REQUIRED_OBJECTS="GRY_APPLICANT_IDENTITIES GRY_OUTBOX_EVENTS GRY_BRANCHES
GRY_APP_USERS.PREFERRED_BRANCHES_ID GRY_DEVICES GRY_PROPERTY_FACILITIES
GRY_PROPERTIES.LATITUDE GRY_DEVELOPERS.LOGO_KEY GRY_AUTH_OUTBOX_EVENTS
GRY_APP_USERS.EMAIL_HASH GRY_APP_USERS.ACCOUNT_NUMBER GRY_NOTIFICATIONS.CHANNEL
GRY_SIMULATION_PARAMETERS"

# Mencetak objek wajib yang belum ada (kosong = skema lengkap).
missing_objects() {
  {
    echo "WHENEVER SQLERROR EXIT FAILURE"
    echo "$connect_app"
    echo "SET HEADING OFF FEEDBACK OFF PAGESIZE 0 LINESIZE 200"
    echo "WITH need (obj) AS ("
    first=true
    for obj in $REQUIRED_OBJECTS; do
      if [ "$first" = true ]; then first=false; else echo "  UNION ALL"; fi
      echo "  SELECT '$obj' FROM dual"
    done
    echo ")"
    echo "SELECT obj FROM need n WHERE NOT EXISTS ("
    echo "  SELECT 1 FROM user_tab_columns c"
    echo "  WHERE c.table_name = REGEXP_SUBSTR(n.obj, '^[^.]+')"
    echo "    AND (INSTR(n.obj, '.') = 0 OR c.column_name = SUBSTR(n.obj, INSTR(n.obj, '.') + 1)));"
    echo "EXIT"
  } | sqlplus_oracle | tr -d '\r' | sed -e 's/^[ \t]*//' -e '/^$/d'
}

# Error SQL di log beserta file yang sedang dijalankan (penanda "== file").
show_sql_errors() {
  awk '/^== / { file = substr($0, 4) } /^(ORA|SP2|PLS)-[0-9]+/ { print "      [" file "] " $0 }' "$DB_LOG" | head -n "${1:-8}"
}

# -----------------------------------------------------------------------------
step "1/6 Memeriksa Docker"
command -v docker >/dev/null || die "Docker belum terpasang. Pasang Docker Desktop: https://www.docker.com/products/docker-desktop/"
docker info >/dev/null 2>&1 || die "Docker Desktop belum menyala. Buka aplikasi Docker, tunggu sampai 'Engine running', lalu ulangi."
compose_version=$(docker compose version --short 2>/dev/null || true)
[ -n "$compose_version" ] || die "Perintah 'docker compose' tidak ada. Perbarui Docker Desktop."
major=$(echo "$compose_version" | sed 's/^v//' | cut -d. -f1)
minor=$(echo "$compose_version" | sed 's/^v//' | cut -d. -f2)
if [ "$major" -lt 2 ] || { [ "$major" -eq 2 ] && [ "$minor" -lt 20 ]; }; then
  die "Docker Compose $compose_version terlalu lama (butuh 2.20+). Perbarui Docker Desktop."
fi
info "Docker Compose $compose_version, arsitektur $(uname -m)"

# -----------------------------------------------------------------------------
step "2/6 File rahasia"
present=0
missing=""
for f in "$ENV_API" "$ENV_NOTIF" "$AUTH_SECRETS"; do
  if [ -f "$f" ]; then present=$((present + 1)); else missing="$missing $f"; fi
done

if [ "$present" -eq 0 ]; then
  info "Belum ada file rahasia: membuat yang baru untuk database baru."
  secrets=$(docker run --rm "$NODE_IMAGE" node -e '
    const c = require("crypto");
    const word = (n) => c.randomBytes(n).toString("base64").replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
    console.log(c.randomBytes(32).toString("base64"));
    console.log("Db" + word(30) + "7");
    console.log("Or" + word(30) + "9");')
  field_key=$(echo "$secrets" | sed -n 1p)
  db_password=$(echo "$secrets" | sed -n 2p)
  oracle_pwd=$(echo "$secrets" | sed -n 3p)
  [ -n "$oracle_pwd" ] || die "Gagal membuat password acak."

  cp bhap-api/.env.example "$ENV_API"
  set_env "$ENV_API" DB_USER ALP_DEV
  set_env "$ENV_API" DB_PASSWORD "$db_password"
  set_env "$ENV_API" ORACLE_PWD "$oracle_pwd"
  set_env "$ENV_API" FIELD_ENCRYPTION_KEY "$field_key"

  cp notification/.env.example "$ENV_NOTIF"
  set_env "$ENV_NOTIF" DB_USER ALP_DEV
  set_env "$ENV_NOTIF" DB_PASSWORD "$db_password"

  firebase_json=$(ls notification/secrets/*.json 2>/dev/null | head -n 1 || true)
  if [ -n "$firebase_json" ]; then
    name=$(basename "$firebase_json")
    set_env "$ENV_NOTIF" PUSH_PROVIDER fcm
    set_env "$ENV_NOTIF" FIREBASE_SERVICE_ACCOUNT_FILE "secrets/$name"
    set_env "$ENV_API" FIREBASE_SERVICE_ACCOUNT_FILE "../notification/secrets/$name"
    info "Service account Firebase ditemukan: push FCM dan pengumuman aktif."
  fi

  cat >"$AUTH_SECRETS" <<EOF
# Dibuat scripts/setup.sh. Jangan di-commit.
spring:
  rabbitmq:
    addresses: "amqp://bhap:bhap-dev-password@localhost:5672"
  datasource:
    username: ALP_DEV
    password: "$db_password"
app:
  # Sama dengan FIELD_ENCRYPTION_KEY di bhap-api/.env.
  field-encryption-key: "$field_key"
  loki:
    username:
    password:
EOF
  info "Dibuat: $ENV_API, $ENV_NOTIF, $AUTH_SECRETS"
  warn "Simpan cadangan ketiga file ini. Kunci enkripsi hilang = data nasabah tidak bisa dibaca."
elif [ "$present" -lt 3 ]; then
  die "File rahasia tidak lengkap, kurang:$missing
       Salin SEMUA dari laptop lama (lihat DOCKER.md), atau hapus yang ada supaya dibuat baru."
else
  info "Memakai file rahasia yang sudah ada."
fi

for f in "$ENV_API" "$ENV_NOTIF" "$AUTH_SECRETS"; do strip_cr "$f"; done # salinan dari Windows

DB_USER=$(get_env "$ENV_API" DB_USER)
DB_PASSWORD=$(get_env "$ENV_API" DB_PASSWORD)
ORACLE_PWD=$(get_env "$ENV_API" ORACLE_PWD)
[ -n "$DB_USER" ] && [ -n "$DB_PASSWORD" ] || die "DB_USER/DB_PASSWORD kosong di $ENV_API."
[ "$DB_PASSWORD" != ganti_password_ini ] || die "DB_PASSWORD di $ENV_API masih contoh. Isi dulu."
if [ -z "$ORACLE_PWD" ] || [ "$ORACLE_PWD" = ganti_password_ini ]; then
  ORACLE_PWD=$(docker run --rm "$NODE_IMAGE" node -e 'console.log("Or" + require("crypto").randomBytes(24).toString("base64").replace(/[^A-Za-z0-9]/g, "").slice(0, 20) + "9")')
  set_env "$ENV_API" ORACLE_PWD "$ORACLE_PWD"
  info "ORACLE_PWD dibuat baru di $ENV_API."
fi
echo "$DB_USER" | grep -Eq '^[A-Za-z][A-Za-z0-9_]{0,29}$' || die "DB_USER harus huruf/angka/_ (contoh ALP_DEV)."
case "$DB_PASSWORD$ORACLE_PWD" in *\"*) die "Password database tidak boleh memuat tanda kutip dua (\")." ;; esac

# Ketiga service harus memakai user dan kunci yang sama.
[ "$(get_env "$ENV_NOTIF" DB_USER)" = "$DB_USER" ] || die "DB_USER di $ENV_NOTIF berbeda dengan $ENV_API."
[ "$(get_env "$ENV_NOTIF" DB_PASSWORD)" = "$DB_PASSWORD" ] || die "DB_PASSWORD di $ENV_NOTIF berbeda dengan $ENV_API."
[ "$(get_yaml_value "$AUTH_SECRETS" username)" = "$DB_USER" ] || die "datasource.username di $AUTH_SECRETS berbeda dengan DB_USER."
[ "$(get_yaml_value "$AUTH_SECRETS" password)" = "$DB_PASSWORD" ] || die "datasource.password di $AUTH_SECRETS berbeda dengan DB_PASSWORD."
field_key=$(get_env "$ENV_API" FIELD_ENCRYPTION_KEY)
[ -n "$field_key" ] || die "FIELD_ENCRYPTION_KEY kosong di $ENV_API."
[ "$(get_yaml_value "$AUTH_SECRETS" field-encryption-key)" = "$field_key" ] ||
  die "app.field-encryption-key di $AUTH_SECRETS berbeda dengan FIELD_ENCRYPTION_KEY di $ENV_API."
info "User database dan kunci enkripsi sama di ketiga service."

if [ ! -f "$KEYS_DIR/private.pem" ]; then
  mkdir -p "$KEYS_DIR"
  docker run --rm -v "$ROOT_DIR/$KEYS_DIR:/out" "$NODE_IMAGE" node -e '
    const { generateKeyPairSync } = require("crypto");
    const fs = require("fs");
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    fs.writeFileSync("/out/private.pem", privateKey, { mode: 0o600 });
    fs.writeFileSync("/out/public.pem", publicKey);'
  info "Kunci JWT baru dibuat di $KEYS_DIR."
  warn "public.pem ikut berganti (terlacak git): jangan di-commit dari mesin ini."
else
  info "Kunci JWT sudah ada."
fi
# Di Linux izin file ikut masuk ke container. private.pem dibuat container root
# (mode 600), sedangkan auth berjalan sebagai user non-root "app": tanpa ini auth
# gagal start dengan "private.pem (Permission denied)". Mac/Windows tidak terdampak.
if [ "$(uname -s)" = Linux ]; then
  docker run --rm -v "$ROOT_DIR/$KEYS_DIR:/out" "$NODE_IMAGE" sh -c \
    "chown $(id -u):$(id -g) /out/private.pem /out/public.pem && chmod 644 /out/private.pem /out/public.pem"
fi

# -----------------------------------------------------------------------------
step "3/6 Konfigurasi compose (.env root)"
[ -f .env ] || printf '# Dibuat scripts/setup.sh: Oracle ikut di compose. Jangan di-commit.\n' >.env
strip_cr .env
set_env .env COMPOSE_PROFILES db
set_env .env DOCKER_DB_CONNECT_STRING oracle:1521/FREEPDB1
set_env .env ORACLE_PWD "$ORACLE_PWD"
GATEWAY_PORT=${GATEWAY_PORT:-$(get_env .env GATEWAY_PORT)}
GATEWAY_PORT=${GATEWAY_PORT:-8080}
info "Profil db aktif; gateway di port $GATEWAY_PORT."

# Origin web dan cookie refresh token, diberikan saat menjalankan skrip, mis. di server:
#   WEB_ORIGINS=https://web.example.com AUTH_COOKIE_SECURE=true AUTH_COOKIE_SAMESITE=None bash scripts/setup.sh
# Tanpa itu nilai di .env root dipakai (default http://localhost:5173).
for key in WEB_ORIGINS AUTH_COOKIE_SECURE AUTH_COOKIE_SAMESITE; do
  value=${!key:-}
  [ -z "$value" ] || set_env .env "$key" "$value"
done
WEB_ORIGINS=$(get_env .env WEB_ORIGINS)
WEB_ORIGINS=${WEB_ORIGINS:-http://localhost:5173}
cors_origins=()
IFS=',' read -ra origin_items <<<"$WEB_ORIGINS"
for origin in "${origin_items[@]}"; do
  origin=$(printf '%s' "$origin" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's:/*$::')
  [ -n "$origin" ] || continue
  printf '%s' "$origin" | grep -Eq '^https?://[^/[:space:]*]+$' ||
    die "WEB_ORIGINS berisi \"$origin\". Tulis origin persis seperti di browser, mis. https://web.example.com
       atau http://1.2.3.4:5173 (tanpa path, tanpa *), dipisah koma."
  cors_origins+=("$origin")
done
[ "${#cors_origins[@]}" -gt 0 ] || die "WEB_ORIGINS di .env root kosong."

cookie_secure=$(get_env .env AUTH_COOKIE_SECURE)
cookie_samesite=$(get_env .env AUTH_COOKIE_SAMESITE)
if [ "$(printf '%s' "$cookie_samesite" | tr '[:upper:]' '[:lower:]')" = none ] && [ "$cookie_secure" != true ]; then
  die "AUTH_COOKIE_SAMESITE=None butuh AUTH_COOKIE_SECURE=true (dan HTTPS); browser menolak cookie-nya."
fi
if [ -n "$(get_env .env GATEWAY_CORS_ORIGINS_REGEX)" ]; then
  warn "GATEWAY_CORS_ORIGINS_REGEX di .env root menimpa regex yang dibuat dari WEB_ORIGINS. Hapus barisnya kecuali memang perlu."
fi
info "Origin web (CORS): ${cors_origins[*]}"

# -----------------------------------------------------------------------------
step "4/6 Menyalakan Oracle"
docker compose up -d oracle
oracle_id=$(docker compose ps -q oracle)
info "Menunggu database siap. Pertama kali 3-5 menit (database dibuat dari nol)..."
waited=0
while :; do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$oracle_id" 2>/dev/null || echo missing)
  [ "$status" = healthy ] && break
  if [ "$status" = unhealthy ] || [ "$waited" -ge 1200 ]; then
    die "Oracle tidak siap ($status). Cek: docker compose logs oracle
       Kalau volume oradata berasal dari percobaan lama dengan ORACLE_PWD lain,
       hapus dengan: docker compose down && docker volume rm bhap-app_oradata"
  fi
  sleep 10
  waited=$((waited + 10))
  [ $((waited % 60)) -eq 0 ] && info "... $((waited / 60)) menit"
done
info "Oracle siap."

# -----------------------------------------------------------------------------
step "5/6 Skema database"
connect_app="CONNECT $DB_USER/\"$DB_PASSWORD\"@//localhost:1521/FREEPDB1"

sqlplus_oracle >/dev/null <<EOF || die "Gagal membuat user $DB_USER (login SYSTEM). Cek ORACLE_PWD di .env root."
WHENEVER SQLERROR EXIT FAILURE
CONNECT system/"$ORACLE_PWD"@//localhost:1521/FREEPDB1
DECLARE
  n NUMBER;
BEGIN
  SELECT COUNT(*) INTO n FROM dba_users WHERE username = UPPER('$DB_USER');
  IF n = 0 THEN
    EXECUTE IMMEDIATE 'CREATE USER $DB_USER IDENTIFIED BY "$DB_PASSWORD"';
  END IF;
END;
/
GRANT CONNECT, RESOURCE, CREATE VIEW, UNLIMITED TABLESPACE TO $DB_USER;
EXIT
EOF

tables=$(sqlplus_oracle <<EOF | tr -d '[:space:]'
WHENEVER SQLERROR EXIT FAILURE
$connect_app
SET HEADING OFF FEEDBACK OFF PAGESIZE 0
SELECT COUNT(*) FROM user_tables WHERE table_name = 'GRY_APP_USERS';
EXIT
EOF
) || die "Login sebagai $DB_USER gagal. Password di .env berbeda dengan user yang sudah ada di database."

reset_hint="Database di mesin ini hanya berisi data contoh? Mulai ulang dari nol:
         docker compose down -v && bash scripts/setup.sh
       Ada data yang perlu disimpan? Jalankan file SQL yang kurang:
         bash scripts/run-sql.sh <folder>/sql/<file>.sql"

if [ "$tables" = 0 ]; then
  info "Database kosong: menjalankan SQL (beberapa menit, termasuk 50.000 data uji)..."
  # Daftar file diambil dari 00-run-all.sql lalu dijalankan satu per satu dengan
  # penanda "== file", supaya setiap error di log jelas asal filenya. Path
  # "../../auth/sql/..." di 00-run-all relatif terhadap bhap-api/sql.
  run_all_files=$(sed -n 's/^@@//p' bhap-api/sql/00-run-all.sql | tr -d '\r')
  [ -n "$run_all_files" ] || die "Daftar file di bhap-api/sql/00-run-all.sql kosong."
  {
    echo "$connect_app"
    echo "SET DEFINE OFF"
    echo "SET SQLBLANKLINES ON"
    echo "SET SERVEROUTPUT ON"
    echo "SET ECHO ON"
    for f in $run_all_files; do
      echo "PROMPT == bhap-api/sql/$f"
      echo "@/bhap/bhap-api/sql/$f"
    done
    for f in 02-outbox 03-pii-phone 04-pii-name-email 05-wondr-account; do
      echo "PROMPT == auth/sql/$f.sql"
      echo "@/bhap/auth/sql/$f.sql"
    done
    for f in 01-notifications 02-mask-recipient 03-push-channel; do
      echo "PROMPT == notification/sql/$f.sql"
      echo "@/bhap/notification/sql/$f.sql"
    done
    echo "EXIT"
  } | sqlplus_oracle >"$DB_LOG" 2>&1 || true
  errors=$(grep -cE '^(ORA|SP2|PLS)-[0-9]+' "$DB_LOG" || true)
  missing=$(missing_objects) || die "Gagal memeriksa skema sesudah SQL. Lihat $DB_LOG."
  if [ -n "$missing" ]; then
    printf '\n\033[1;31mSQL gagal: skema belum lengkap.\033[0m Kurang: %s\n' "$(echo $missing)" >&2
    echo "    Error di $DB_LOG ($errors), dengan file asalnya:" >&2
    show_sql_errors 10 >&2
    die "Kirim baris di atas (dan $DB_LOG bila perlu) ke tim backend.
       $reset_hint"
  fi
  if [ "$errors" -gt 0 ]; then
    warn "Skema lengkap, tapi ada $errors pesan error di $DB_LOG:"
    show_sql_errors 5
  else
    info "SQL selesai tanpa error, skema lengkap (log: $DB_LOG)."
  fi
else
  missing=$(missing_objects) || die "Gagal memeriksa skema."
  if [ -n "$missing" ]; then
    die "Skema database belum lengkap, kurang: $(echo $missing)
       Biasanya karena setup sebelumnya terhenti di tengah SQL.
       $reset_hint"
  fi
  info "Skema sudah lengkap: SQL dilewati supaya data tidak terhapus."
fi

# Akun contoh yang masih memakai penanda dari 02-seed.sql (password belum dipasang).
placeholder=$(sqlplus_oracle <<EOF | tr -d '[:space:]'
WHENEVER SQLERROR EXIT FAILURE
$connect_app
SET HEADING OFF FEEDBACK OFF PAGESIZE 0
SELECT COUNT(*) FROM gry_app_users WHERE role = 'ADMIN' AND password_hash = 'HASH-SIMULASI-BUKAN-PASSWORD';
EXIT
EOF
) || die "Gagal membaca gry_app_users."

# -----------------------------------------------------------------------------
step "6/6 Build dan menyalakan semua service"
docker compose build

if [ "$placeholder" != 0 ]; then
  info "Memasang password akun contoh ($SEED_PASSWORD)..."
  update_sql=$(docker compose run --rm --no-deps -T \
    -v "$ROOT_DIR/bhap-api/scripts:/app/scripts:ro" \
    bhap-api node scripts/hash-password.js "$SEED_PASSWORD" --all | tr -d '\r' | sed -n '/^UPDATE/,/^COMMIT;/p')
  [ -n "$update_sql" ] || die "Gagal membuat hash password akun contoh."
  result=$(printf 'WHENEVER SQLERROR EXIT FAILURE\n%s\n%s\nEXIT\n' "$connect_app" "$update_sql" | sqlplus_oracle) ||
    die "Gagal memasang password akun contoh."
  info "$(echo "$result" | grep -i 'updated' | head -n 1 | sed 's/^ *//')"
fi

# Data nasabah (penghasilan, tanggal lahir, alamat, ...) disimpan terenkripsi,
# sedangkan sql/*.sql membuat kolomnya NUMBER/DATE. Tanpa migrasi ini submit
# pengajuan gagal di Oracle. Migrasinya aman diulang; dijalankan saat bhap-api mati.
pii_column_type() {
  sqlplus_oracle <<EOF | tr -d '[:space:]'
WHENEVER SQLERROR EXIT FAILURE
$connect_app
SET HEADING OFF FEEDBACK OFF PAGESIZE 0
SELECT data_type FROM user_tab_columns WHERE table_name = 'GRY_APPLICATIONS' AND column_name = 'MONTHLY_INCOME';
EXIT
EOF
}
if [ "$(pii_column_type)" != VARCHAR2 ]; then
  info "Mengenkripsi kolom data nasabah (db:encrypt-pii)..."
  docker compose stop bhap-api >/dev/null 2>&1 || true
  docker compose run --rm --no-deps -T \
    -v "$ROOT_DIR/bhap-api/scripts:/app/scripts:ro" \
    bhap-api node scripts/encrypt-pii.js || die "Migrasi enkripsi data nasabah gagal (lihat pesan di atas)."
  [ "$(pii_column_type)" = VARCHAR2 ] ||
    die "Kolom data nasabah belum terenkripsi setelah migrasi. Kirim output di atas ke tim backend."
  info "Kolom data nasabah terenkripsi."
else
  info "Kolom data nasabah sudah terenkripsi."
fi

docker compose up -d
info "Menunggu gateway dan bhap-api..."
waited=0
until curl -fsS "http://localhost:$GATEWAY_PORT/api/v1/health" >/dev/null 2>&1; do
  [ "$waited" -lt 300 ] || die "bhap-api belum sehat setelah 5 menit. Cek: docker compose logs bhap-api gateway"
  sleep 5
  waited=$((waited + 5))
done
info "Health OK: http://localhost:$GATEWAY_PORT/api/v1/health"

info "Menunggu auth (Spring Boot)..."
waited=0
login_ok=false
auth_crashed=false
# Jeda 7 detik: login dibatasi gateway 10/menit; lebih cepat dari itu hasilnya 429.
while [ "$waited" -lt 600 ]; do
  restarts=$(docker inspect -f '{{.RestartCount}}' "$(docker compose ps -aq auth)" 2>/dev/null || echo 0)
  if [ "${restarts:-0}" -gt 0 ]; then auth_crashed=true; break; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://localhost:$GATEWAY_PORT/api/v1/auth/login" \
    -H 'Content-Type: application/json' \
    -d "{\"email\":\"andi@example.com\",\"password\":\"$SEED_PASSWORD\"}" || true)
  if [ "$code" = 200 ]; then login_ok=true; break; fi
  # 401 = auth jalan tapi password akun contoh bukan rahasia123 (database lama).
  if [ "$code" = 401 ]; then break; fi
  sleep 7
  waited=$((waited + 7))
done
if [ "$auth_crashed" = true ]; then
  die "Auth gagal start (container restart). Penyebabnya:
         docker compose logs auth --tail 80 | grep -E 'ERROR|ORA-|Caused by'
       Kirim hasilnya ke tim backend."
elif [ "$login_ok" = true ]; then
  info "Login andi@example.com / $SEED_PASSWORD berhasil."
elif [ "$code" = 401 ]; then
  warn "Auth jalan, tapi andi@example.com tidak bisa login dengan $SEED_PASSWORD (password akun di database ini berbeda)."
else
  die "Login gagal (HTTP ${code:-?}); service lain sudah jalan. Lihat penyebabnya:
         docker compose logs auth --tail 80 | grep -E 'ERROR|ORA-|Caused by'
       Kirim hasilnya ke tim backend."
fi

# Preflight seperti browser, ke auth dan bhap-api lewat gateway.
cors_ok=true
for origin in "${cors_origins[@]}"; do
  for path in /api/v1/auth/login /api/v1/applications; do
    allow=$(curl -s -o /dev/null -D - -X OPTIONS "http://localhost:$GATEWAY_PORT$path" \
      -H "Origin: $origin" -H 'Access-Control-Request-Method: POST' \
      -H 'Access-Control-Request-Headers: content-type,authorization' |
      tr -d '\r' | awk -F': ' 'tolower($1) == "access-control-allow-origin" { print $2 }' || true)
    if [ "$allow" != "$origin" ]; then
      cors_ok=false
      warn "CORS $origin -> $path ditolak (Access-Control-Allow-Origin: ${allow:-tidak ada})."
    fi
  done
done
if [ "$cors_ok" = true ]; then
  info "CORS OK untuk: ${cors_origins[*]}"
else
  warn "Cek WEB_ORIGINS di .env root, lalu: docker compose up -d (bukan restart)."
fi

cat <<EOF

$(printf '\033[1;32m')Selesai.$(printf '\033[0m')

  API (lewat gateway)  http://localhost:$GATEWAY_PORT/api/v1
  Health               http://localhost:$GATEWAY_PORT/api/v1/health
  Mailpit (email)      http://localhost:8026
  RabbitMQ             http://localhost:15674   (bhap / bhap-dev-password)
  Oracle (SQL client)  localhost:1521/FREEPDB1  user $DB_USER
  Origin web (CORS)    ${cors_origins[*]}

  Akun contoh: admin@example.com, staff1@example.com, andi@example.com
               password $SEED_PASSWORD (bila database dibuat oleh skrip ini)

  Sehari-hari:  docker compose up -d   |   docker compose down   |   docker compose logs -f
EOF
