#!/usr/bin/env bash
# Restore to a uniquely named NEW database on an operator-designated test server.
set -euo pipefail
umask 077
[[ $# == 1 && -f "$1" && -f "$1.sha256" ]] || { echo "Usage: $0 COMPLETE_BACKUP.dump" >&2; exit 2; }
: "${PILOT_RESTORE_ADMIN_SERVICE:?Set a libpq service for the separate rehearsal server}"
[[ "${PILOT_RESTORE_CONFIRM_ISOLATED:-}" == YES ]] || { echo 'Set PILOT_RESTORE_CONFIRM_ISOLATED=YES only for a disposable rehearsal server.' >&2; exit 2; }
[[ "$PILOT_RESTORE_ADMIN_SERVICE" =~ ^[A-Za-z0-9_.-]+$ ]] || { echo "Invalid service name" >&2; exit 2; }
[[ "$PILOT_RESTORE_ADMIN_SERVICE" != "${PILOT_BACKUP_PG_SERVICE:-}" ]] || { echo "Restore and backup service names must differ" >&2; exit 2; }

read -r expected name < "$1.sha256"
[[ "$expected" =~ ^[0-9a-f]{64}$ && "$name" == "$(basename "$1")" ]] || { echo 'Invalid checksum record' >&2; exit 1; }
[[ "$(sha256sum "$1" | cut -d' ' -f1)" == "$expected" ]] || { echo 'Backup checksum mismatch' >&2; exit 1; }
# Check client/target compatibility before creating even a disposable database.
admin="service=$PILOT_RESTORE_ADMIN_SERVICE dbname=postgres"
server_version="$(psql "$admin" -X -At -v ON_ERROR_STOP=1 -c 'SHOW server_version_num')"
[[ "$server_version" =~ ^[0-9]+$ ]] || { echo "Unable to determine PostgreSQL rehearsal server version" >&2; exit 1; }
version="$(pg_restore --version)"
[[ "$version" =~ PostgreSQL\)\ ([0-9]+) && "${BASH_REMATCH[1]}" == "$((server_version / 10000))" ]] ||
  { echo "pg_restore must match PostgreSQL rehearsal server major $((server_version / 10000)); found $version" >&2; exit 1; }
pg_restore --list "$1" >/dev/null
db="pilot_restore_$(date -u +%Y%m%d%H%M%S)_$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')"
target="service=$PILOT_RESTORE_ADMIN_SERVICE dbname=$db"
start=$(date +%s)
createdb --maintenance-db="$admin" --template=template0 "$db"
# Never restore with --clean or --create. Only the newly generated DB is used.
[[ "$(psql "$target" -X -At -v ON_ERROR_STOP=1 -c 'select current_database()')" == "$db" ]]
trap 'echo "Rehearsal failed; inspect isolated database $db (not automatically deleted)." >&2' ERR
pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname="$target" "$1"
psql "$target" -X -v ON_ERROR_STOP=1 <<'SQL'
SELECT count(*) AS migration_count FROM "__EFMigrationsHistory";
SELECT 'tenants' AS entity,count(*) FROM tenants
UNION ALL SELECT 'sales',count(*) FROM sales
UNION ALL SELECT 'sale_lines',count(*) FROM sale_lines
UNION ALL SELECT 'customer_account_entries',count(*) FROM customer_account_entries
UNION ALL SELECT 'audit_logs',count(*) FROM audit_logs;
SQL
printf 'Rehearsal passed: database=%s seconds=%s checksum=%s\n' "$db" "$(($(date +%s)-start))" "$expected"
