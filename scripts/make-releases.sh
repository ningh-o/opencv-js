#!/usr/bin/env bash
# make-releases.sh — Create/refresh one GitHub Release per built OpenCV version. CI-only.
#
# Expects artifact directories named dist-<npmVersion> (as uploaded by the
# build workflow), each containing the packaged opencv.js. The release is
# tagged v<base-version> where base is the OpenCV version without any republish
# suffix (e.g. artifacts dist-5.1.0 and dist-5.1.0-rev.2 both land on v5.1.0); an
# existing release gets its assets and notes overwritten so reruns stay
# idempotent.
#
# Usage: make-releases.sh <downloaded-artifacts-root>
# Requires: gh CLI authenticated via GH_TOKEN and GH_REPO set.
set -euo pipefail

root="${1:?usage: make-releases.sh <downloaded-artifacts-root>}"

if [ ! -d "$root" ]; then
  echo "ERROR: artifacts directory not found: $root" >&2
  exit 1
fi

assets_root="$(mktemp -d)"

# The npm package name is read from one of the packaged package.json files so
# the release notes always match what was actually published.
package_json="$(find "$root" -maxdepth 2 -name package.json | sort | head -n 1 || true)"
package_name="opencv-js"
if [ -n "$package_json" ]; then
  package_name="$(jq -r '.name' "$package_json")"
fi

# Artifact names dist-<npmVersion> -> unique base versions by stripping the
# dist- prefix and any republish suffix (-rev.N).
bases="$(ls "$root" | sed -E 's/^dist-//' | sed -E 's/-.*//' | sort -u)"

for base in $bases; do
  assets_dir="$assets_root/v$base"
  mkdir -p "$assets_dir"
  notes="$assets_dir/notes.md"

  {
    echo "Self-built OpenCV.js **${base}** artifacts, built in CI from the official OpenCV ${base} sources with Emscripten (WebAssembly + SIMD)."
    echo
    echo "Install from npm: \`npm install ${package_name}@${base}\`, or \`npm install ${package_name}\` for the newest build."
    echo
    echo "| Asset | npm version | Size | SHA256 |"
    echo "| --- | --- | --- | --- |"
  } > "$notes"

  for dir in "$root"/dist-"$base"*; do
    npm_version="$(jq -r '.version' "$dir/package.json")"
    src="$dir/opencv.js"
    if [ ! -f "$src" ]; then
      echo "WARN: no opencv.js artifact in $dir — skipping" >&2
      continue
    fi
    asset="opencv-${npm_version}.js"
    cp "$src" "$assets_dir/$asset"
    sha="$(sha256sum "$src" | cut -d' ' -f1)"
    size_h="$(du -h "$src" | cut -f1)"
    echo "| \`${asset}\` | ${npm_version} | ${size_h} | \`${sha}\` |" >> "$notes"
  done

  tag="v$base"
  if gh release view "$tag" > /dev/null 2>&1; then
    gh release upload "$tag" "$assets_dir"/*.js --clobber
    gh release edit "$tag" --notes-file "$notes"
    echo "Refreshed assets of existing release $tag"
  else
    gh release create "$tag" "$assets_dir"/*.js --title "OpenCV.js $base" --notes-file "$notes"
    echo "Created release $tag"
  fi
done
