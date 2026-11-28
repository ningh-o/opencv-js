#!/usr/bin/env node
// gen-types.mjs — Generate dist/index.d.ts from a built opencv.js artifact.
//
// The declarations must never drift from what was published, so they are
// generated FROM the artifact itself at packaging time: the script loads the
// built module, enumerates its runtime surface, and merges it into the curated
// template (types/template.d.ts). Curated classes that disappear from the
// artifact fail the generation — drift surfaces as a build failure (and thus
// an issue), never as stale declarations.
//
// Usage: node scripts/gen-types.mjs --dir dist

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { resolve } from "node:path";

const args = parseArgs({ options: { dir: { type: "string", default: "dist" } } });
const artifactPath = resolve(args.values.dir, "opencv.js");
const outPath = resolve(args.values.dir, "index.d.ts");
const templatePath = resolve(import.meta.dirname, "../types/template.d.ts");

// Load the artifact via CJS require: the UMD wrapper contains sloppy-mode-only
// code (`Module = {}` implicit global), which would throw if evaluated as ESM
// (e.g. when the nearest package.json sets "type": "module").
const require = createRequire(import.meta.url);
const cv = await require(artifactPath);

// Names of the interfaces curated in the template (every one must exist as a
// constructible class in the artifact, otherwise the template has drifted).
const template = readFileSync(templatePath, "utf8");
const curatedNames = [...template.matchAll(/export interface (\w+)/g)]
  .map((m) => m[1])
  .filter((n) => n !== "CvModule");

const safeIdent = (name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name);

const members = [];
const generated = new Set();
for (const name of Object.keys(cv)) {
  if (!safeIdent(name) || name === "default") continue;
  generated.add(name);
  const value = cv[name];
  if (typeof value === "number") {
    members.push(`  readonly ${name}: number;`);
    continue;
  }
  if (typeof value !== "function") {
    members.push(`  ${name}: any;`);
    continue;
  }
  // Curated names cover both embind handle classes (Mat, MatVector, ...) and
  // embind value types (Point, Size, ...) whose prototypes look exactly like
  // free functions', so the template list is the source of truth for them.
  if (curatedNames.includes(name)) {
    members.push(`  ${name}: { new (...args: any[]): ${name} };`);
    continue;
  }
  // Non-curated embind classes carry methods on their prototype chain (own
  // properties or a chained handle base); free functions look plain.
  const proto = value.prototype ?? Object.prototype;
  const protoMethods = Object.getOwnPropertyNames(proto).filter((n) => n !== "constructor");
  const chainedHandle = Object.getPrototypeOf(proto) !== Object.prototype;
  if (protoMethods.length > 0 || chainedHandle) {
    members.push(`  ${name}: { new (...args: any[]): any; [key: string]: any };`);
  } else {
    members.push(`  ${name}: (...args: any[]) => any;`);
  }
}

// Anti-drift check: every curated interface must be backed by the artifact.
const missing = curatedNames.filter((n) => !generated.has(n));
if (missing.length > 0) {
  console.error(`ERROR: curated classes missing from the artifact: ${missing.join(", ")}`);
  console.error("Update types/template.d.ts to match the actual OpenCV API, then rebuild.");
  process.exit(1);
}

const generatedBlock = members.join("\n");
const output = template.replace("/* @GENERATED_MEMBERS@ */", generatedBlock);
writeFileSync(outPath, output);
console.log(`Generated ${outPath}: ${members.length} members from ${artifactPath} (curated: ${curatedNames.length} classes)`);
