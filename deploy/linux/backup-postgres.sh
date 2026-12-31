#!/usr/bin/env bash
set -euo pipefail

: "${PILOT_BACKUP_PG_SERVICE:?Set PILOT_BACKUP_PG_SERVICE to a libpq service name configured in a protected pg_service.conf}"
backup_dir="${PILOT_BACKUP_DIR:-/var/backups/pilot/postgres}"
retention_days="${PILOT_BACKUP_RETENTION_DAYS:-30}"
if [[ ! "$retention_days" =~ ^[1-9][0-9]{0,2}$ ]]; then
  echo "PILOT_BACKUP_RETENTION_DAYS must be an integer from 1 to 999." >&2
  exit 2
fi

umask 077
install -d -m 0700 "$backup_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$backup_dir/pilot-$stamp.dump"
temporary="$final.partial"
trap 'rm -f "$temporary"' EXIT

pg_dump --format=custom --no-owner --no-acl --dbname="service=$PILOT_BACKUP_PG_SERVICE" --file="$temporary"
pg_restore --list "$temporary" >/dev/null
mv -- "$temporary" "$final"
find "$backup_dir" -type f -name 'pilot-*.dump' -mtime "+$retention_days" -delete
printf 'Created and inspected %s\n' "$final"
