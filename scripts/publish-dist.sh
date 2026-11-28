#!/usr/bin/env bash
# publish-dist.sh — Publish packaged build artifacts to npm. CI-only.
#
# Runs in the sequential release job (not the parallel build matrix) so that
# dist-tags converge deterministically: artifacts are published in ascending
# npm-version order, and a family tag ("latest" for plain versions, the variant
# name for suffixed ones, e.g. core) is only moved when the version being
# published is the highest member of its family on the registry. A partial run
# (older versions missing while newer ones are already published) must not drag
# the family tag backward — in that case the npm version string itself is used
# as a neutral tag.
#
# Usage: publish-dist.sh <downloaded-artifacts-root>
set -euo pipefail

root="${1:?usage: publish-dist.sh <downloaded-artifacts-root>}"

if [ ! -d "$root" ]; then
  echo "ERROR: artifacts directory not found: $root" >&2
  exit 1
fi

# sort -V orders plain versions before their suffixed variants and lower versions
# before higher ones (dist-4.13.0 < dist-4.13.0-core < dist-4.14.0 < ... < dist-5.1.0).
for dir in $(ls "$root" | sort -V); do
  # Absolute path: a relative path like "dists/dist-5.0.0-core" would be parsed
  # by npm as a GitHub user/repo shorthand (EALLOWGIT) instead of a folder.
  pkg_dir="$(cd "$root/$dir" && pwd)"
  name="$(jq -r '.name' "$pkg_dir/package.json")"
  version="$(jq -r '.version' "$pkg_dir/package.json")"

  if npm view "${name}@${version}" version > /dev/null 2>&1; then
    echo "${name}@${version} is already published — skipping"
    continue
  fi

  # Family tag: the plain versions and the -default.N republishes form the
  # "latest" family; -core.N republishes form the "core" family.
  case "$version" in
    *-core.*)
      family="core"
      suffix="core"
      ;;
    *-default.*)
      family="latest"
      suffix="default"
      ;;
    *)
      family="latest"
      suffix=""
      ;;
  esac

  # Highest version of this family currently on the registry (semver-aware).
  # The latest family spans plain versions AND -default.N republishes, so a
  # republish never drags the tag below a plain release.
  highest="$(npm view "$name" versions --json 2>/dev/null | suffix="$suffix" python3 -c '
import json, os, re
import sys
suffix = os.environ["suffix"]
def key(v):
    return tuple(int(x) for x in v.split("."))
members = []
for v in json.load(sys.stdin):
    if suffix == "default":
        m = re.match(r"^(\d+\.\d+\.\d+)(?:-default\.\d+)?$", v)
        if m:
            members.append(m.group(1))
    elif suffix:
        m = re.match(r"^(\d+\.\d+\.\d+)-" + re.escape(suffix) + r"\.\d+$", v)
        if m:
            members.append(m.group(1))
    elif re.match(r"^\d+\.\d+\.\d+$", v):
        members.append(v)
print(max(members, key=key) if members else "0.0.0")
')"

  # Move the family tag only when this version is at the top of its family.
  # Otherwise fall back to a fixed neutral tag — npm rejects tag names that
  # look like semver ranges, so the version string itself cannot be used.
  base="${version%%-*}"
  maxv="$(printf '%s\n%s\n' "$highest" "$base" | sort -V | tail -n1)"
  if [ "$base" = "$maxv" ]; then
    tag="$family"
  else
    tag="legacy"
  fi

  echo "Publishing ${name}@${version} (dist-tag: ${tag})"
  # Retry once for registry write races; scoped packages need --access public.
  npm publish "$pkg_dir" --provenance --access public --tag "$tag" \
    || npm publish "$pkg_dir" --provenance --access public --tag "$tag"
done
