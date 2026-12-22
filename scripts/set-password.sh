#!/usr/bin/env bash
# =============================================================================
# scripts/set-password.sh -- Mengganti password akun di database compose.
# Wajib sebelum API dibuka ke publik: akun contoh memakai rahasia123.
#
#   bash scripts/set-password.sh admin@example.com staff1@example.com staff2@example.com
#
# Password diminta lewat prompt (tidak tampil, tidak masuk riwayat terminal)
# dan dipakai untuk semua email yang disebut. Minimal 8 karakter.
# Butuh stack compose menyala (bash scripts/setup.sh).
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT_DIR=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1

[ $# -gt 0 ] || { echo "Pakai: bash scripts/set-password.sh <email> [email ...]" >&2; exit 1; }

get_env() {
  awk -v k="$2" 'index($0, k "=") == 1 { v = substr($0, length(k) + 2) } END { print v }' "$1" |
    tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}
DB_USER=$(get_env bhap-api/.env DB_USER)
DB_PASSWORD=$(get_env bhap-api/.env DB_PASSWORD)

for email in "$@"; do
  echo "$email" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' || { echo "Bukan email: $email" >&2; exit 1; }
done

printf 'Password baru: '
read -rs password
printf '\nUlangi password: '
read -rs again
printf '\n'
[ "$password" = "$again" ] || { echo "Password tidak sama." >&2; exit 1; }
[ ${#password} -ge 8 ] || { echo "Password minimal 8 karakter." >&2; exit 1; }
case "$password" in *"'"*) echo "Password tidak boleh memuat tanda kutip satu (')." >&2; exit 1 ;; esac

for email in "$@"; do
  # hash-password.js membuat UPDATE yang cocok untuk email terenkripsi (email_hash).
  update_sql=$(docker compose run --rm --no-deps -T \
    -v "$ROOT_DIR/bhap-api/scripts:/app/scripts:ro" \
    bhap-api node scripts/hash-password.js "$password" "$email" | tr -d '\r' | sed -n '/^UPDATE/,/^COMMIT;/p')
  [ -n "$update_sql" ] || { echo "Gagal membuat hash untuk $email." >&2; exit 1; }

  result=$(printf 'WHENEVER SQLERROR EXIT FAILURE\nCONNECT %s/"%s"@//localhost:1521/FREEPDB1\n%s\nEXIT\n' \
    "$DB_USER" "$DB_PASSWORD" "$update_sql" |
    docker compose exec -T oracle sqlplus -s -L /nolog) || { echo "Gagal mengubah $email." >&2; exit 1; }

  if echo "$result" | grep -Eq '^ *1 row updated'; then
    echo "OK  $email"
  else
    echo "!!  $email tidak ditemukan (tidak ada yang diubah)"
  fi
done
