#!/usr/bin/env bash
# =============================================================================
# scripts/run-sql.sh -- Menjalankan file SQL di Oracle compose (profil db)
# sebagai user aplikasi dari bhap-api/.env. Untuk migrasi baru setelah git pull.
#
#   bash scripts/run-sql.sh bhap-api/sql/19-rate-effective-date.sql
#   bash scripts/run-sql.sh auth/sql/05-wondr-account.sql notification/sql/03-push-channel.sql
#
# Hanya file di bhap-api/sql, auth/sql, dan notification/sql (folder yang
# dipasang ke container oracle). Login sekali; berhenti di error pertama.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1

[ $# -gt 0 ] || { echo "Pakai: bash scripts/run-sql.sh <file.sql> [file.sql ...]" >&2; exit 1; }

get_env() {
  awk -v k="$2" 'index($0, k "=") == 1 { v = substr($0, length(k) + 2) } END { print v }' "$1" |
    tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}
DB_USER=$(get_env bhap-api/.env DB_USER)
DB_PASSWORD=$(get_env bhap-api/.env DB_PASSWORD)

for file in "$@"; do
  case "$file" in
    bhap-api/sql/*.sql | auth/sql/*.sql | notification/sql/*.sql) ;;
    *) echo "Di luar folder sql yang dipasang: $file" >&2; exit 1 ;;
  esac
  [ -f "$file" ] || { echo "Tidak ada: $file" >&2; exit 1; }
done

{
  echo "WHENEVER SQLERROR EXIT FAILURE"
  echo "CONNECT $DB_USER/\"$DB_PASSWORD\"@//localhost:1521/FREEPDB1"
  echo "SET DEFINE OFF"
  echo "SET SQLBLANKLINES ON"
  echo "SET SERVEROUTPUT ON"
  for file in "$@"; do
    echo "PROMPT == $file"
    echo "@/bhap/$file"
  done
  echo "EXIT"
} | docker compose exec -T -e NLS_LANG=AMERICAN_AMERICA.AL32UTF8 oracle sqlplus -s -L /nolog
