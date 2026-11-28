#!/usr/bin/env node
// gen-types.mjs — Generate dist/index.d.ts from a built opencv.js artifact.
//
// The declarations must never drift from what was published, so they are
// generated FROM the artifact itself at packaging time:
// - every exported member is enumerated at runtime and typed by its actual kind;
// - for every embind class, the prototype method names are emitted as an
//   instance interface, giving accurate IDE completion for the full API;
// - a small set of curated interfaces (types/template.d.ts) provide precise
//   signatures for the frozen core types (Mat, Point, Rect, ...). Generation
//   FAILS if a curated class disappears from the artifact — drift surfaces as
//   a build failure (and thus an issue), never as stale declarations.
//
// Usage: node scripts/gen-types.mjs --dir dist [--note "..."]

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { resolve } from "node:path";

const args = parseArgs({
  options: {
    dir: { type: "string", default: "dist" },
    note: { type: "string", default: "" },
  },
});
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

// Embind handle classes carry methods on their prototype chain (own
// properties or a chained handle base); free functions look plain.
const isClass = (fn) => {
  const proto = fn.prototype ?? Object.prototype;
  const ownMethods = Object.getOwnPropertyNames(proto).filter((n) => n !== "constructor");
  const chainedHandle = Object.getPrototypeOf(proto) !== Object.prototype;
  return ownMethods.length > 0 || chainedHandle;
};

// Methods of an embind class instance: own prototype methods plus the universal
// handle methods every instance exposes.
const instanceMethods = (fn) => {
  const names = new Set(Object.getOwnPropertyNames(fn.prototype ?? {}));
  names.add("delete");
  names.add("isDeleted");
  names.add("deleteLater");
  return [...names].filter((n) => n !== "constructor" && safeIdent(n)).sort();
};

const curated = new Set(curatedNames);
const memberLines = [];
const instanceInterfaces = [];
const generated = new Set();

for (const name of Object.keys(cv)) {
  if (!safeIdent(name) || name === "default") continue;
  generated.add(name);
  const value = cv[name];

  if (typeof value === "number") {
    memberLines.push(`  readonly ${name}: number;`);
    continue;
  }
  if (typeof value !== "function") {
    memberLines.push(`  ${name}: any;`);
    continue;
  }

  if (isClass(value)) {
    if (!curated.has(name)) {
      const methods = instanceMethods(value)
        .map((m) => `  ${m}(...args: any[]): any;`)
        .join("\n");
      instanceInterfaces.push(`export interface ${name}Instance {\n${methods}\n}`);
      memberLines.push(`  ${name}: { new (...args: any[]): ${name}Instance };`);
    } else {
      memberLines.push(`  ${name}: { new (...args: any[]): ${name} };`);
    }
    continue;
  }
  memberLines.push(`  ${name}: (...args: any[]) => any;`);
}

// Anti-drift check: every curated interface must be backed by the artifact.
const missing = curatedNames.filter((n) => !generated.has(n));
if (missing.length > 0) {
  console.error(`ERROR: curated classes missing from the artifact: ${missing.join(", ")}`);
  console.error("Update types/template.d.ts to match the actual OpenCV API, then rebuild.");
  process.exit(1);
}

const note = args.values.note ? `\n\nGenerated for: ${args.values.note}` : "";
const header = `/**
 * TypeScript declarations for @ningh-o/opencv-js — GENERATED from the built
 * opencv.js artifact by scripts/gen-types.mjs. Do not edit by hand: member
 * names and shapes come from the artifact itself, so they can never drift
 * from what was published.${note}
 *
 * Free functions are typed as (...args: any[]) => any because WebAssembly
 * exports carry no argument information; the curated interfaces below have
 * precise signatures for the frozen core types.
 */`;

const generatedBlock = memberLines.join("\n");
const instanceBlock = instanceInterfaces.join("\n\n");
let output = template.replace("/* @GENERATED_MEMBERS@ */", generatedBlock);
output = output.replace("export interface CvModule {", `${instanceBlock ? `${instanceBlock}\n\n` : ""}export interface CvModule {`);
output = output.replace(/^(\/\/[^\n]*\n)+/, `${header.trim()}\n`);
writeFileSync(outPath, output);
console.log(`Generated ${outPath}: ${memberLines.length} members, ${instanceInterfaces.length} class interfaces from ${artifactPath} (curated: ${curatedNames.length} classes)`);
