#!/usr/bin/env bash
# Disposable filesystem regression tests; no real systemd commands or DB access.
set -euo pipefail
ops="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
sandbox="$(mktemp -d)"
trap 'rm -rf -- "$sandbox"' EXIT
root="$sandbox/pilot"
a=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
b=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
short="${b:0:7}"
mkdir -p "$root/releases" "$sandbox/bin"
make_release() {
  local name="$1" sha="$2" dir="$root/releases/$1" file
  mkdir -p "$dir/api" "$dir/web/.next" "$dir/marketing"
  for file in api/Pos.Api.dll api/Pos.Api.deps.json api/Pos.Api.runtimeconfig.json web/server.js web/.next/BUILD_ID marketing/index.html; do
    printf '%s\n' "$sha" > "$dir/$file"
  done
  jq -n --arg commit "$sha" '{commit:$commit,repository:"Koush98/pilot",runId:"123"}' > "$dir/manifest.json"
}
make_release "$a" "$a"
make_release "$short" "$b"
ln -s "releases/$a" "$root/current"
original="$(readlink "$root/current")"
cat > "$sandbox/bin/systemctl" <<'MOCK'
#!/usr/bin/env bash
[[ "$1" == show && "$3" == --value && "$4" =~ ^pilot-(api|web)\.service$ ]] || exit 99
case "$2" in
  --property=LoadState) echo "${MOCK_LOAD_STATE:-loaded}" ;;
  --property=ActiveState) echo "${MOCK_ACTIVE_STATE:-inactive}" ;;
  *) exit 99 ;;
esac
MOCK
chmod +x "$sandbox/bin/systemctl"
export PATH="$sandbox/bin:$PATH"
preflight() { bash "$ops/rollback-preflight.sh" "$root" "$a" "$b" "$@"; }
rollback() { bash "$ops/rollback-release.sh" "$root" "$a" "$b" "$@"; }
reject() {
  if "$@" >"$sandbox/rejected.log" 2>&1; then
    echo "Unexpected success: $*" >&2; exit 1
  fi
  [[ "$(readlink "$root/current")" == "$original" ]]
}

# Both full SHA and legacy short-directory manifest are required/verified.
[[ "$(preflight --print-target)" == "$root/releases/$short" ]]
[[ "$(readlink "$root/current")" == "$original" ]]
reject bash "$ops/rollback-preflight.sh" "$root" "$b" "$a"
mv "$root/releases/$short/manifest.json" "$sandbox/manifest"
reject preflight
mv "$sandbox/manifest" "$root/releases/$short/manifest.json"
cp "$root/releases/$short/manifest.json" "$sandbox/manifest"
jq --arg a "$a" '.commit=$a' "$sandbox/manifest" > "$root/releases/$short/manifest.json"
reject preflight
cp "$sandbox/manifest" "$root/releases/$short/manifest.json"
jq '.runId="invalid"' "$sandbox/manifest" > "$root/releases/$short/manifest.json"
reject preflight
cp "$sandbox/manifest" "$root/releases/$short/manifest.json"
make_release "$b" "$b"
reject preflight
rm -rf "$root/releases/$b"
mv "$root/releases/$short/web/server.js" "$sandbox/server.js"
reject preflight
ln -s "$sandbox/server.js" "$root/releases/$short/web/server.js"
reject preflight
rm "$root/releases/$short/web/server.js"
mv "$sandbox/server.js" "$root/releases/$short/web/server.js"
mv "$root/releases/$short" "$sandbox/external"
ln -s "$sandbox/external" "$root/releases/$short"
reject preflight
rm "$root/releases/$short"
mv "$sandbox/external" "$root/releases/$short"

reject rollback
export MOCK_ACTIVE_STATE=active
reject rollback --confirm-reviewed-and-drained
export MOCK_ACTIVE_STATE=activating
reject rollback --confirm-reviewed-and-drained
unset MOCK_ACTIVE_STATE
export MOCK_LOAD_STATE=not-found
reject rollback --confirm-reviewed-and-drained
unset MOCK_LOAD_STATE
exec 8>"$root/.release.lock"
flock -n 8
reject rollback --confirm-reviewed-and-drained
flock -u 8
exec 8>&-
# Actual pointer change, with separate release contents, no DB or real units.
rollback --confirm-reviewed-and-drained
[[ "$(readlink -f "$root/current")" == "$root/releases/$short" ]]
[[ "$(cat "$root/current/api/Pos.Api.dll")" == "$b" ]]
bash "$ops/rollback-release.sh" "$root" "$b" "$a" --confirm-reviewed-and-drained
[[ "$(readlink -f "$root/current")" == "$root/releases/$a" ]]
[[ "$(cat "$root/current/api/Pos.Api.dll")" == "$a" ]]
echo 'Rollback regression tests passed (negative cases, atomic switch and switch-back).'
