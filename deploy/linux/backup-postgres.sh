#!/usr/bin/env bash
set -euo pipefail

: "${PILOT_BACKUP_PG_SERVICE:?Set PILOT_BACKUP_PG_SERVICE to a libpq service configured in a protected pg_service.conf}"
backup_dir="${PILOT_BACKUP_DIR:-/var/backups/pilot/postgres}"
retention_days="${PILOT_BACKUP_RETENTION_DAYS:-30}"
if [[ ! "$retention_days" =~ ^[1-9][0-9]{0,2}$ ]]; then
  echo "PILOT_BACKUP_RETENTION_DAYS must be an integer from 1 to 999." >&2
  exit 2
fi
[[ "$PILOT_BACKUP_PG_SERVICE" =~ ^[A-Za-z0-9_.-]+$ ]] || { echo "Invalid service name" >&2; exit 2; }

# A newer dump client can emit settings unsupported by the source server's major.
server_version="$(psql "service=$PILOT_BACKUP_PG_SERVICE" -X -At -v ON_ERROR_STOP=1 -c 'SHOW server_version_num')"
[[ "$server_version" =~ ^[0-9]+$ ]] || { echo "Unable to determine PostgreSQL server version" >&2; exit 1; }
for client in pg_dump pg_restore; do
  version="$("$client" --version)"
  [[ "$version" =~ PostgreSQL\)\ ([0-9]+) && "${BASH_REMATCH[1]}" == "$((server_version / 10000))" ]] ||
    { echo "$client must match PostgreSQL server major $((server_version / 10000)); found $version" >&2; exit 1; }
done

umask 077
install -d -m 0700 "$backup_dir"
exec 9>"$backup_dir/.backup.lock"
flock -n 9 || { echo "Another backup is running" >&2; exit 1; }
stamp="$(date -u +%Y%m%dT%H%M%S%NZ)"
final="$backup_dir/pilot-$stamp.dump"
temporary="$(mktemp "$backup_dir/.backup.XXXXXXXX")"
checksum="$(mktemp "$backup_dir/.checksum.XXXXXXXX")"
trap 'rm -f -- "$temporary" "$checksum"' EXIT

pg_dump --format=custom --no-owner --no-acl --dbname="service=$PILOT_BACKUP_PG_SERVICE" --file="$temporary"
pg_restore --list "$temporary" >/dev/null
hash="$(sha256sum "$temporary" | cut -d' ' -f1)"
printf '%s  %s\n' "$hash" "$(basename "$final")" > "$checksum"
# Publish the checksum last; consumers consider a backup ready only when both exist.
mv -- "$temporary" "$final"
mv -- "$checksum" "$final.sha256"
find "$backup_dir" -maxdepth 1 -type f -name 'pilot-*.dump' -mtime "+$retention_days" -print0 |
  while IFS= read -r -d '' old; do rm -f -- "$old.sha256" "$old"; done
printf '%s\n' "$final"
