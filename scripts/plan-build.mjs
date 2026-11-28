#!/usr/bin/env node
// plan-build.mjs — Compute the GitHub Actions build matrix for pending OpenCV.js builds.
//
// Reads versions.json (version manifest), checks the npm registry, and emits a
// JSON document (stdout) describing every manifest version that is not published
// yet. Failures are still reported as JSON on stdout so that CI failure-reporting
// steps can attach them to an issue; human-readable errors go to stderr.
//
// Exit codes:
//   0 — success (matrix may be empty, meaning everything is already published)
//   1 — npm registry unreachable, target package not usable, or invalid input

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const REGISTRY_BASE = "https://registry.npmjs.org";

const args = parseArgs({
  options: {
    manifest: { type: "string", default: "versions.json" },
    versions: { type: "string", default: "" },
    force: { type: "boolean", default: false },
  },
});

function fail(message, payload) {
  console.error(`ERROR: ${message}`);
  console.log(JSON.stringify(payload ?? { registryReachable: true, packageStatus: "unknown", publishedVersions: [], count: 0, missingCount: 0, matrix: { include: [] } }, null, 2));
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(readFileSync(args.values.manifest, "utf8"));
} catch (err) {
  fail(`cannot read manifest: ${err.message}`);
}

const requestedVersions = args.values.versions.split(",").map((s) => s.trim()).filter(Boolean);
const versionList = requestedVersions.length > 0 ? requestedVersions : manifest.versions.map((v) => v.version);

// 1. Preflight: is the npm registry reachable?
let registryReachable = false;
try {
  const res = await fetch(`${REGISTRY_BASE}/-/ping`, { signal: AbortSignal.timeout(15000) });
  registryReachable = res.ok;
} catch {
  registryReachable = false;
}
if (!registryReachable) {
  fail("npm registry is not reachable at https://registry.npmjs.org — aborting before any build", {
    registryReachable,
    packageStatus: "unknown",
    publishedVersions: [],
    count: 0,
    missingCount: 0,
    matrix: { include: [] },
  });
}

// 2. Preflight: is the target npm package usable? A package that has never been
//    published cannot be published from CI either, because npm trusted publishing
//    (OIDC) requires the package to exist and be bound to a trusted publisher first.
let packageRes;
try {
  packageRes = await fetch(`${REGISTRY_BASE}/${manifest.package}`, {
    headers: { accept: "application/vnd.npm.install-v1+json" },
    signal: AbortSignal.timeout(30000),
  });
} catch (err) {
  fail(`npm registry request for package "${manifest.package}" failed: ${err.message}`, {
    registryReachable,
    packageStatus: "unknown",
    publishedVersions: [],
    count: 0,
    missingCount: 0,
    matrix: { include: [] },
  });
}

let packageStatus = "unknown";
let publishedVersions = [];
if (packageRes.status === 404) {
  packageStatus = "unclaimed";
} else if (packageRes.ok) {
  const doc = await packageRes.json();
  const versions = doc.versions ?? {};
  // A registry document without any published version is an unpublish tombstone
  // (npm keeps those after an unpublish). The name must be claimed again via a
  // normal publish before CI can publish to it.
  if (doc.time?.unpublished || Object.keys(versions).length === 0) {
    packageStatus = "unpublished";
  } else {
    packageStatus = "published";
    publishedVersions = Object.keys(versions);
  }
} else {
  fail(`unexpected npm registry response ${packageRes.status} for package "${manifest.package}"`, {
    registryReachable,
    packageStatus,
    publishedVersions,
    count: 0,
    missingCount: 0,
    matrix: { include: [] },
  });
}
if (packageStatus !== "published") {
  fail(
    `npm package "${manifest.package}" is ${packageStatus} — CI cannot publish to it yet. ` +
      'npm trusted publishing (OIDC) requires the package to exist: claim the name once with a ' +
      'placeholder publish and bind this repository/workflow as its trusted publisher on npmjs.com ' +
      '(see README "One-time npm setup").',
    {
      registryReachable,
      packageStatus,
      publishedVersions,
      count: 0,
      missingCount: 0,
      matrix: { include: [] },
    },
  );
}

// 3. Build the matrix from every manifest version whose npm version is missing.
// npm versions are immutable, so a recipe change that requires republishing is
// expressed with an explicit npmVersion override on the manifest entry
// (e.g. "npmVersion": "5.1.0-rev.2" — the rev counter is the republish round);
// without one the npm version equals the
// OpenCV version.
const include = [];
let missingCount = 0;
for (const version of versionList) {
  const entry = manifest.versions.find((v) => v.version === version) ?? {};
  const npmVersion = entry.npmVersion ?? version;
  const alreadyPublished = publishedVersions.includes(npmVersion);
  if (alreadyPublished && !args.values.force) continue;
  if (!alreadyPublished) missingCount += 1;
  include.push({
    version,
    packageName: manifest.package,
    npmVersion,
    emsdk: entry.emsdk ?? manifest.defaults?.emsdk ?? "4.0.20",
    cmakeOptions: (entry.cmakeOptions ?? []).join(" "),
    buildFlags: entry.buildFlags ?? "",
  });
}

console.log(
  JSON.stringify(
    {
      registryReachable,
      packageStatus,
      publishedVersions: publishedVersions.sort(),
      count: include.length,
      missingCount,
      matrix: { include },
    },
    null,
    2,
  ),
);
