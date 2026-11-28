#!/usr/bin/env node
// smoke-test.mjs — Load a built opencv.js artifact in Node and assert the
// variant-specific API surface. CI-only (runs in the build job before the
// artifact is published), but safe to run locally against any dist/ folder.
//
// Usage: node scripts/smoke-test.mjs --dir dist --variant default|core
//
// Exit codes: 0 — all checks pass; 1 — one or more checks failed.

import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const args = parseArgs({
  options: {
    dir: { type: "string", default: "dist" },
    variant: { type: "string", default: "default" },
  },
});

const artifactPath = resolve(args.values.dir, "opencv.js");
const variant = args.values.variant;
if (!["default", "core"].includes(variant)) {
  console.error(`ERROR: unknown variant "${variant}"`);
  process.exit(1);
}

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
}

// 1. The package export is a Promise resolving to the initialized module
//    (the UMD wrapper wraps a MODULARIZE emscripten build).
const mod = await import(pathToFileURL(artifactPath).href);
const cv = await mod.default;
check("export resolves to the initialized module", !!cv);

// 2. Core surface present in every variant.
check("cv.Mat is a constructor", typeof cv.Mat === "function");
check("cv.MatVector is a constructor", typeof cv.MatVector === "function");
check("cv.getBuildInformation is a function", typeof cv.getBuildInformation === "function");
check("cv.CV_8UC1 constant exists", typeof cv.CV_8UC1 === "number");
check("cv.cvtColor is a function (imgproc)", typeof cv.cvtColor === "function");
check("cv.GaussianBlur is a function (imgproc)", typeof cv.GaussianBlur === "function");

// 3. Basic functional round-trip: allocate, fill, read back, release.
//    NOTE: calling ANY method on a Mat after delete() throws a BindingError
//    (embind rejects deleted pointers), so assert everything BEFORE freeing.
{
  const mat = new cv.Mat(4, 4, cv.CV_8UC1);
  let ok = mat.rows === 4 && mat.cols === 4 && !mat.empty() && mat.data instanceof Uint8Array;
  mat.data[0] = 137;
  ok = ok && mat.ucharAt(0, 0) === 137;
  const info = cv.getBuildInformation();
  ok = ok && typeof info === "string" && info.includes("OpenCV");
  let freed = false;
  try {
    mat.delete();
    freed = true;
  } catch {
    freed = false;
  }
  ok = ok && freed;
  check("Mat round-trip (alloc, write, read, free)", ok);
}

// 4. Variant-specific API surface: the whitelist filter is what actually
//    tree-shakes the bindings, so verify it took effect. Symbol choice matters:
//    getPredefinedDictionary/readNet exist in OpenCV 4.x and 5.x defaults,
//    while e.g. CascadeClassifier disappeared from the 5.x bindings.
if (variant === "default") {
  check("default variant binds objdetect (cv.getPredefinedDictionary)", typeof cv.getPredefinedDictionary === "function");
  check("default variant binds dnn (cv.readNet)", typeof cv.readNet === "function");
} else {
  check("core variant does NOT bind objdetect", cv.getPredefinedDictionary === undefined, `typeof=${typeof cv.getPredefinedDictionary}`);
  check("core variant does NOT bind dnn", cv.readNet === undefined, `typeof=${typeof cv.readNet}`);
}

// 5. Bound API surface is non-trivial (a broken whitelist yields a tiny module).
const exported = Object.keys(cv).length;
check("module exports a real API surface", exported > 100, `${exported} members`);

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length > 0) {
  console.error(`ERROR: smoke test failed for variant "${variant}"`);
  process.exit(1);
}
console.log(`Smoke test OK: ${artifactPath} (${variant} variant)`);
