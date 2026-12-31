#!/usr/bin/env bash
# Inspect a trusted, approved CI artifact and stage without changing current/services/DB.
set -euo pipefail
umask 022
[[ $# == 3 ]] || { echo "Usage: $0 ARTIFACT.tar.gz EXPECTED_COMMIT RELEASES_DIRECTORY" >&2; exit 2; }
artifact="$(realpath "$1")"
commit="$2"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo 'Expected full commit required' >&2; exit 2; }
[[ -f "$artifact" && -f "$artifact.sha256" ]] || { echo 'Artifact/checksum missing' >&2; exit 2; }
read -r hash filename < "$artifact.sha256"
[[ "$hash" =~ ^[0-9a-f]{64}$ && "$filename" == "$(basename "$artifact")" && "$(sha256sum "$artifact" | cut -d' ' -f1)" == "$hash" ]] || { echo 'Artifact checksum mismatch' >&2; exit 1; }
root="$(realpath -m "$3")"
[[ "$root" != / && "$(basename "$root")" != current ]] || { echo 'Expected a dedicated releases directory' >&2; exit 2; }
install -d -m 0755 "$root"
destination="$root/$commit"
[[ ! -e "$destination" && ! -L "$destination" ]] || { echo "Release already exists: $destination" >&2; exit 1; }
stage="$(mktemp -d "$root/.stage.XXXXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
# A package may contain internal relative symlinks (Next standalone). Reject
# absolute/escaping links, special files, and archive writes through symlinked parents.
python3 - "$artifact" "$stage" <<'PY'
import posixpath, sys, tarfile
archive, dest = sys.argv[1:]
def safe(name):
    return not name.startswith('/') and posixpath.normpath(name) != '..' and not posixpath.normpath(name).startswith('../')
with tarfile.open(archive, 'r:gz') as tf:
    members = tf.getmembers()
    links = {posixpath.normpath(m.name) for m in members if m.issym() or m.islnk()}
    for m in members:
        name = posixpath.normpath(m.name)
        if not safe(m.name) or not (m.isfile() or m.isdir() or m.issym() or m.islnk()):
            raise SystemExit(f'Unsafe archive member: {m.name}')
        parent = posixpath.dirname(name)
        while parent not in ('', '.', '/'):
            if parent in links:
                raise SystemExit(f'Archive writes through link: {m.name}')
            parent = posixpath.dirname(parent)
        if m.issym() and (m.linkname.startswith('/') or not safe(posixpath.join(posixpath.dirname(name), m.linkname))):
            raise SystemExit(f'Unsafe symlink: {m.name}')
        if m.islnk() and not safe(m.linkname):
            raise SystemExit(f'Unsafe hardlink: {m.name}')
    tf.extractall(dest, filter='data')
PY
jq -e --arg commit "$commit" '.commit == $commit and .repository == "Koush98/pilot" and (.runId|test("^[0-9]+$"))' "$stage/manifest.json" >/dev/null
for required in api/Pos.Api.dll web/server.js efbundle marketing/index.html; do
  [[ -f "$stage/$required" ]] || { echo "Missing $required" >&2; exit 1; }
done
[[ -x "$stage/efbundle" ]] || { echo 'Migration bundle is not executable' >&2; exit 1; }
chmod 0755 "$stage"
# Never replace an existing directory, even under concurrent staging.
mv -T -n -- "$stage" "$destination"
[[ ! -d "$stage" ]] || { echo 'Concurrent staging conflict' >&2; exit 1; }
printf 'Staged %s (no deployment or migration performed)\n' "$destination"
