#!/usr/bin/env bash
# Read-only check. Does not restart services, switch links or restore a DB.
set -euo pipefail
[[ $# == 3 ]] || { echo "Usage: $0 INSTALL_ROOT EXPECTED_CURRENT_COMMIT VETTED_PREVIOUS_COMMIT" >&2; exit 2; }
root="$(realpath "$1")"
current="$2"
previous="$3"
[[ "$current" =~ ^[0-9a-f]{40}$ && "$previous" =~ ^[0-9a-f]{40}$ && "$current" != "$previous" ]] || exit 2
[[ -L "$root/current" && "$(realpath "$root/current")" == "$root/releases/$current" ]] || { echo 'Current release differs from expectation' >&2; exit 1; }
for commit in "$current" "$previous"; do
  dir="$root/releases/$commit"
  [[ -d "$dir" && ! -L "$dir" && -f "$dir/api/Pos.Api.dll" && -f "$dir/web/server.js" ]] || { echo "Incomplete release $commit" >&2; exit 1; }
  jq -e --arg commit "$commit" '.commit == $commit and .repository == "Koush98/pilot"' "$dir/manifest.json" >/dev/null
done
printf 'Rollback binaries present: %s -> %s\n' "$current" "$previous"
echo 'Still requires explicit approval, schema compatibility review, write drain, and health checks. Do not automatically revert migrations or restore production data.'
