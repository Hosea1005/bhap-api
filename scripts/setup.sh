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
#   3. Menulis .env di root (profil "db": Oracle ikut di compose).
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
# muncul di daftar proses.
sqlplus_oracle() { docker compose exec -T oracle sqlplus -s -L /nolog; }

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

fresh_db=false
if [ "$tables" = 0 ]; then
  fresh_db=true
  info "Database kosong: menjalankan SQL (beberapa menit, termasuk 50.000 data uji)..."
  {
    echo "$connect_app"
    echo "SET DEFINE OFF"
    echo "SET SQLBLANKLINES ON"
    echo "SET ECHO OFF"
    echo "SET SERVEROUTPUT ON"
    echo "@/bhap/bhap-api/sql/00-run-all.sql"
    for f in 02-outbox 03-pii-phone 04-pii-name-email 05-wondr-account; do echo "@/bhap/auth/sql/$f.sql"; done
    for f in 01-notifications 02-mask-recipient 03-push-channel; do echo "@/bhap/notification/sql/$f.sql"; done
    echo "EXIT"
  } | sqlplus_oracle >"$DB_LOG" 2>&1 || true
  errors=$(grep -cE '^(ORA|SP2|PLS)-[0-9]+' "$DB_LOG" || true)
  if [ "$errors" -gt 0 ]; then
    warn "$errors pesan error di $DB_LOG. Lima yang pertama:"
    grep -E '^(ORA|SP2|PLS)-[0-9]+' "$DB_LOG" | head -n 5 | sed 's/^/      /'
  else
    info "SQL selesai tanpa error (log: $DB_LOG)."
  fi
else
  info "Skema sudah ada: SQL dilewati supaya data tidak terhapus."
fi

# -----------------------------------------------------------------------------
step "6/6 Build dan menyalakan semua service"
docker compose build

if [ "$fresh_db" = true ]; then
  info "Memasang password akun contoh ($SEED_PASSWORD)..."
  update_sql=$(docker compose run --rm --no-deps -T \
    -v "$ROOT_DIR/bhap-api/scripts:/app/scripts:ro" \
    bhap-api node scripts/hash-password.js "$SEED_PASSWORD" --all | tr -d '\r' | sed -n '/^UPDATE/,/^COMMIT;/p')
  [ -n "$update_sql" ] || die "Gagal membuat hash password akun contoh."
  result=$(printf 'WHENEVER SQLERROR EXIT FAILURE\n%s\n%s\nEXIT\n' "$connect_app" "$update_sql" | sqlplus_oracle) ||
    die "Gagal memasang password akun contoh."
  info "$(echo "$result" | grep -i 'updated' | head -n 1 | sed 's/^ *//')"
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
while [ "$waited" -lt 240 ]; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://localhost:$GATEWAY_PORT/api/v1/auth/login" \
    -H 'Content-Type: application/json' \
    -d "{\"email\":\"andi@example.com\",\"password\":\"$SEED_PASSWORD\"}" || true)
  if [ "$code" = 200 ]; then login_ok=true; break; fi
  # 401 = auth jalan tapi password akun contoh bukan rahasia123 (database lama).
  if [ "$code" = 401 ]; then break; fi
  sleep 5
  waited=$((waited + 5))
done
if [ "$login_ok" = true ]; then
  info "Login andi@example.com / $SEED_PASSWORD berhasil."
elif [ "$code" = 401 ]; then
  warn "Auth jalan, tapi andi@example.com tidak bisa login dengan $SEED_PASSWORD (password akun di database ini berbeda)."
else
  warn "Login belum berhasil (HTTP ${code:-?}). Cek: docker compose logs auth"
fi

cat <<EOF

$(printf '\033[1;32m')Selesai.$(printf '\033[0m')

  API (lewat gateway)  http://localhost:$GATEWAY_PORT/api/v1
  Health               http://localhost:$GATEWAY_PORT/api/v1/health
  Mailpit (email)      http://localhost:8026
  RabbitMQ             http://localhost:15674   (bhap / bhap-dev-password)
  Oracle (SQL client)  localhost:1521/FREEPDB1  user $DB_USER

  Akun contoh: admin@example.com, staff1@example.com, andi@example.com
               password $SEED_PASSWORD (bila database dibuat oleh skrip ini)

  Sehari-hari:  docker compose up -d   |   docker compose down   |   docker compose logs -f
EOF
