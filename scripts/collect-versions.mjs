#!/usr/bin/env node
// collect-versions.mjs — Sync versions.json with new stable OpenCV releases.
//
// The manifest is append-only: the seeded versions are retained forever and the
// scheduled sync only ADDS stable releases (X.Y.Z tags) that are newer than the
// configured `autoAddFloor` and not present yet. Nothing is ever removed — npm
// versions are permanent anyway, and a version accidentally dropped from the
// manifest is restored by the next sync. Prints a JSON summary on stdout; the
// calling workflow commits the change when "changed" is true.

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const OPENCV_REPO = "opencv/opencv";
const STABLE_TAG = /^(\d+)\.(\d+)\.(\d+)$/;

const args = parseArgs({
  options: { manifest: { type: "string", default: "versions.json" } },
});

const manifest = JSON.parse(readFileSync(args.values.manifest, "utf8"));
const floor = manifest.autoAddFloor ?? "0.0.0";

const semverCompare = (a, b) => {
  const ka = a.split(".").map(Number);
  const kb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (ka[i] !== kb[i]) return ka[i] - kb[i];
  }
  return 0;
};

const headers = { accept: "application/vnd.github+json" };
if (process.env.GITHUB_TOKEN) {
  headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
}

// Release pages come newest-first, so paging can stop once a stable release at or
// below the floor is reached: everything newer than the floor has been seen by then.
const known = new Set(manifest.versions.map((v) => v.version));
const candidates = [];
let reachedFloor = false;
for (let page = 1; page <= 5 && !reachedFloor; page += 1) {
  const res = await fetch(
    `https://api.github.com/repos/${OPENCV_REPO}/releases?per_page=100&page=${page}`,
    { headers, signal: AbortSignal.timeout(30000) },
  );
  if (!res.ok) {
    console.error(`ERROR: GitHub API returned ${res.status}: ${await res.text()}`);
    process.exit(1);
  }
  const batch = await res.json();
  if (!Array.isArray(batch) || batch.length === 0) break;
  for (const release of batch) {
    if (!STABLE_TAG.test(release.tag_name)) continue;
    if (semverCompare(release.tag_name, floor) <= 0) {
      reachedFloor = true;
      break;
    }
    candidates.push(release.tag_name);
  }
}

// Append-only update: keep every existing entry (with its override fields) and add
// the missing stable releases above the floor, oldest first.
const added = [...new Set(candidates)].filter((v) => !known.has(v)).sort(semverCompare);
if (added.length > 0) {
  manifest.versions = [...manifest.versions, ...added.map((version) => ({ version }))];
  writeFileSync(args.values.manifest, `${JSON.stringify(manifest, null, 2)}\n`);
}

console.log(
  JSON.stringify(
    {
      changed: added.length > 0,
      added,
      newest: [...known, ...added].sort(semverCompare).at(-1),
      versions: manifest.versions.map((v) => v.version),
    },
    null,
    2,
  ),
);
