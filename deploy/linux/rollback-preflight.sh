#!/usr/bin/env bash
# Read-only check. Does not restart services, switch links or restore a DB.
set -euo pipefail
fail() { echo "$*" >&2; exit 1; }
usage() { echo "Usage: $0 INSTALL_ROOT EXPECTED_CURRENT_COMMIT VETTED_PREVIOUS_COMMIT [--print-target]" >&2; exit 2; }
[[ $# == 3 || $# == 4 ]] || usage
[[ $# == 3 || "$4" == --print-target ]] || usage
root="$(realpath -e -- "$1")"
current="$2"
previous="$3"
[[ "$current" =~ ^[0-9a-f]{40}$ && "$previous" =~ ^[0-9a-f]{40}$ && "$current" != "$previous" ]] || usage
releases="$root/releases"
[[ -d "$releases" && ! -L "$releases" && "$(realpath -e -- "$releases")" == "$releases" ]] || fail 'Expected a physical releases directory'
[[ -L "$root/current" ]] || fail 'Current release is not a symlink'
active="$(realpath -e -- "$root/current")" || fail 'Current release symlink is broken'

# A legacy short directory name is acceptable only if its trusted manifest
# identifies the exact full commit. Never infer identity from the name alone.
matches_commit() {
  local name="${1##*/}" commit="$2"
  [[ "$name" =~ ^[0-9a-f]{7,40}$ && "$commit" == "$name"* ]]
}
validate_release() {
  local dir="$1" commit="$2" file resolved
  [[ -d "$dir" && ! -L "$dir" && "${dir%/*}" == "$releases" ]] &&
    matches_commit "$dir" "$commit" || fail "Invalid release directory: $dir"
  for file in manifest.json api/Pos.Api.dll api/Pos.Api.deps.json api/Pos.Api.runtimeconfig.json web/server.js web/.next/BUILD_ID marketing/index.html; do
    resolved="$(realpath -e -- "$dir/$file")" || fail "Missing $file in $dir"
    [[ "$resolved" == "$dir/"* && -f "$resolved" && -s "$resolved" ]] || fail "Invalid or escaping $file in $dir"
  done
  jq -se --arg commit "$commit" 'length == 1 and (.[0] | .commit == $commit and .repository == "Koush98/pilot" and (.runId | type == "string" and test("^[0-9]+$")))' "$dir/manifest.json" >/dev/null ||
    fail "Invalid release manifest for $commit in $dir"
}
validate_release "$active" "$current"
# Canonical current must also point directly at the release, not via a second
# link in the releases directory.
link="$(readlink -- "$root/current")"
[[ "$link" == /* ]] || link="$root/$link"
[[ "$(realpath -ms -- "$link")" == "$active" ]] || fail 'Current symlink must point directly to the verified release'

candidates=()
for dir in "$releases"/*; do
  if matches_commit "$dir" "$previous"; then candidates+=("$dir"); fi
done
[[ ${#candidates[@]} == 1 ]] || fail "Expected exactly one directory for previous commit $previous; found ${#candidates[@]}"
target="${candidates[0]}"
validate_release "$target" "$previous"
if [[ ${4:-} == --print-target ]]; then
  printf '%s\n' "$target"
else
  printf 'Rollback binaries present: %s -> %s\n' "$current" "$previous"
  printf 'Current: %s\nTarget: %s\n' "$active" "$target"
  echo 'Still requires explicit approval, schema compatibility review, write drain, and health checks. Do not automatically revert migrations or restore production data.'
fi
