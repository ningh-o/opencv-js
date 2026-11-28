#!/usr/bin/env bash
# publish-dist.sh — Publish packaged build artifacts to npm. CI-only.
#
# Runs in the sequential release job (not the parallel build matrix) so that the
# `latest` dist-tag deterministically ends up on the highest published version:
# artifacts are published in ascending npm-version order, and the default variant
# publishes with --tag latest while suffixed variants publish under their variant
# tag (e.g. core).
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
  pkg_dir="$root/$dir"
  name="$(jq -r '.name' "$pkg_dir/package.json")"
  version="$(jq -r '.version' "$pkg_dir/package.json")"

  if npm view "${name}@${version}" version > /dev/null 2>&1; then
    echo "${name}@${version} is already published — skipping"
    continue
  fi

  # dist-tag: "latest" for plain versions; the variant name for suffixed ones
  # (e.g. 5.1.0-core.0 -> core).
  tag="latest"
  if [[ "$version" == *-* ]]; then
    tag="${version##*-}"
    tag="${tag%.*}"
  fi

  echo "Publishing ${name}@${version} (dist-tag: ${tag})"
  # Retry once for registry write races; scoped packages need --access public.
  npm publish "$pkg_dir" --provenance --access public --tag "$tag" \
    || npm publish "$pkg_dir" --provenance --access public --tag "$tag"
done
