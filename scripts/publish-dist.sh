#!/usr/bin/env bash
# publish-dist.sh — Publish packaged build artifacts to npm. CI-only.
#
# Runs in the sequential release job (not the parallel build matrix) so that
# the `latest` dist-tag converges deterministically: artifacts are published
# in ascending npm-version order, and the `latest` tag is only moved when the
# version being published is at the top of the plain-version family on the
# registry. Older republishes (explicit `npmVersion` overrides like 5.1.0-2)
# get a fixed neutral `legacy` tag so they can never drag the tag backward.
#
# Usage: publish-dist.sh <downloaded-artifacts-root>
set -euo pipefail

root="${1:?usage: publish-dist.sh <downloaded-artifacts-root>}"

if [ ! -d "$root" ]; then
  echo "ERROR: artifacts directory not found: $root" >&2
  exit 1
fi

# sort -V orders plain versions before their numeric-suffix republishes and
# lower versions before higher ones (dist-4.9.0 < dist-4.9.0-2 < dist-4.10.0).
for dir in $(ls "$root" | sort -V); do
  # Absolute path: a relative path like "dists/dist-5.0.0" would be parsed by
  # npm as a GitHub user/repo shorthand (EALLOWGIT) instead of a folder.
  pkg_dir="$(cd "$root/$dir" && pwd)"
  name="$(jq -r '.name' "$pkg_dir/package.json")"
  version="$(jq -r '.version' "$pkg_dir/package.json")"

  if npm view "${name}@${version}" version > /dev/null 2>&1; then
    echo "${name}@${version} is already published — skipping"
    continue
  fi

  # Highest PLAIN version (X.Y.Z) currently on the registry. Republishes with
  # a numeric suffix (X.Y.Z-N) are compared against this: at or above it they
  # may move `latest`, below it they get the neutral `legacy` tag.
  highest="$(npm view "$name" versions --json 2>/dev/null | python3 -c '
import json, re
import sys
def key(v):
    return tuple(int(x) for x in v.split("."))
members = [v for v in json.load(sys.stdin) if re.match(r"^\d+\.\d+\.\d+$", v)]
print(max(members, key=key) if members else "0.0.0")
')"

  base="${version%%-*}"
  maxv="$(printf '%s\n%s\n' "$highest" "$base" | sort -V | tail -n1)"
  if [ "$base" = "$maxv" ]; then
    tag="latest"
  else
    tag="legacy"
  fi

  echo "Publishing ${name}@${version} (dist-tag: ${tag})"
  # Retry once for registry write races; scoped packages need --access public.
  npm publish "$pkg_dir" --provenance --access public --tag "$tag" \
    || npm publish "$pkg_dir" --provenance --access public --tag "$tag"
done
