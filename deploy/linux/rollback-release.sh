#!/usr/bin/env bash
# Switch only the release pointer. Never stop/start services or touch PostgreSQL.
# Run from a trusted copy of the ops scripts, outside current.
set -euo pipefail
umask 077
[[ $# == 4 && "$4" == --confirm-reviewed-and-drained ]] || {
  echo "Usage: $0 INSTALL_ROOT EXPECTED_CURRENT_COMMIT VETTED_PREVIOUS_COMMIT --confirm-reviewed-and-drained" >&2
  echo 'Requires explicit release/schema approval, maintenance mode and stopped services.' >&2
  exit 2
}
root="$(realpath -e -- "$1")"
[[ "$root" != / && -d "$root/releases" && ! -L "$root/releases" ]] || { echo 'Invalid install root' >&2; exit 1; }
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
# Serializes cooperating pointer changes. Never run manual rollout changes concurrently.
[[ ! -L "$root/.release.lock" ]] || { echo 'Invalid lock path' >&2; exit 1; }
exec 9>"$root/.release.lock"
flock -n 9 || { echo 'Another release operation is running' >&2; exit 1; }

target="$(bash "$script_dir/rollback-preflight.sh" "$root" "$2" "$3" --print-target)"
for unit in pilot-api.service pilot-web.service; do
  [[ "$(systemctl show --property=LoadState --value "$unit")" == loaded &&
     "$(systemctl show --property=ActiveState --value "$unit")" == inactive ]] || {
    echo "$unit must be loaded and inactive before switching releases" >&2
    exit 1
  }
done
# The temporary link and destination are in the same filesystem: rename is
# atomic, so readers never observe a missing current symlink.
stage="$(mktemp -d "$root/.rollback.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
ln -s -- "$target" "$stage/current"
[[ "$(bash "$script_dir/rollback-preflight.sh" "$root" "$2" "$3" --print-target)" == "$target" ]]
mv -Tf -- "$stage/current" "$root/current"
[[ "$(realpath -e -- "$root/current")" == "$target" ]]
printf 'Release pointer switched: %s -> %s\n' "$2" "$3"
echo 'Services remain stopped. Start the vetted units and verify health before reopening writes. No database changes were made.'
