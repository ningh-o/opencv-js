#!/usr/bin/env node
// gen-types.mjs — Generate dist/index.d.ts from a built opencv.js artifact.
//
// The declarations must never drift from what was published, so they are
// generated FROM the artifact itself at packaging time:
// - every exported member is enumerated at runtime, typed by its actual kind
//   and grouped into constants / classes / free functions sections;
// - for every embind class, the prototype method names are emitted as an
//   instance interface, giving accurate IDE completion for the full API;
// - a small set of curated interfaces (types/template.d.ts) provide precise
//   signatures for the frozen core types (Mat, Point, Rect, ...). Generation
//   FAILS if a curated class disappears from the artifact — drift surfaces as
//   a build failure (and thus an issue), never as stale declarations.
// - types/template.d.ts carries the usage and memory-model documentation and
//   is the output's header; the generated provenance (package, surface
//   counts, docs URL) is injected at a marker line so it stays accurate for
//   every build.
//
// Usage: node scripts/gen-types.mjs --dir dist [--note "..."] [--docs-url URL]

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { resolve } from "node:path";

const args = parseArgs({
  options: {
    dir: { type: "string", default: "dist" },
    note: { type: "string", default: "" },
    "docs-url": { type: "string", default: "" },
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

// Documentation for the methods emscripten's embind attaches to EVERY handle
// class — the only generated members whose semantics are fully known.
const HANDLE_METHOD_DOCS = {
  delete: " Frees the backing native object; the instance must not be used afterwards.",
  isDeleted: " True once delete() has been called.",
  deleteLater:
    " Schedules deletion of the native object for when the emscripten runtime next processes deferred work (deferred alternative to delete()).",
};

const curated = new Set(curatedNames);
// Member entries carry their source name so each section can be sorted by
// name; multi-line entries (documented members) would otherwise sort by their
// first comment line.
const buckets = { constants: [], classes: [], functions: [], others: [] };
const instanceInterfaces = [];
const generated = new Set();

for (const name of Object.keys(cv)) {
  if (!safeIdent(name) || name === "default") continue;
  generated.add(name);
  const value = cv[name];

  if (typeof value === "number") {
    buckets.constants.push({ name, text: `  readonly ${name}: number;` });
    continue;
  }
  if (typeof value !== "function") {
    buckets.others.push({ name, text: `  ${name}: any;` });
    continue;
  }

  if (isClass(value)) {
    if (!curated.has(name)) {
      const methods = instanceMethods(value)
        .map((m) => {
          const doc = HANDLE_METHOD_DOCS[m];
          return doc
            ? `  /**${doc} */\n  ${m}(...args: any[]): any;`
            : `  ${m}(...args: any[]): any;`;
        })
        .join("\n");
      instanceInterfaces.push(
        `/** Methods available on a cv.${name} instance (generated; arguments and results are typed any). */\nexport interface ${name}Instance {\n${methods}\n}`,
      );
      buckets.classes.push({
        name,
        text: `  ${name}: { new (...args: any[]): ${name}Instance };`,
      });
    } else {
      buckets.classes.push({
        name,
        text: `  /** See the ${name} interface below for usage and memory notes. */\n  ${name}: { new (...args: any[]): ${name} };`,
      });
    }
    continue;
  }
  buckets.functions.push({ name, text: `  ${name}: (...args: any[]) => any;` });
}

// Anti-drift check: every curated interface must be backed by the artifact.
const missing = curatedNames.filter((n) => !generated.has(n));
if (missing.length > 0) {
  console.error(`ERROR: curated classes missing from the artifact: ${missing.join(", ")}`);
  console.error("Update types/template.d.ts to match the actual OpenCV API, then rebuild.");
  process.exit(1);
}

// Deterministic, sectioned member list: alphabetical (case-insensitive) within
// each kind, so the same artifact surface always produces the same file.
const byName = (a, b) =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const section = (title, key) => {
  const items = buckets[key].sort(byName).map((e) => e.text);
  return items.length ? [`  // ---- ${title} ----`, ...items] : [];
};
const memberLines = [
  ...section("Constants", "constants"),
  ...section("Classes (construct with new; release the native handle with delete)", "classes"),
  ...section("Free functions", "functions"),
  ...section("Other exports", "others"),
];

// Provenance injected into the template header so every build documents what
// produced the file and how large the surface is.
if (!template.includes(" * @GENERATED_PROVENANCE@")) {
  console.error('ERROR: types/template.d.ts is missing the " * @GENERATED_PROVENANCE@" marker line');
  process.exit(1);
}
const stats = `${buckets.constants.length} constants, ${buckets.classes.length} classes, ${buckets.functions.length} free functions, ${instanceInterfaces.length} instance interfaces`;
const provenanceLines = [];
if (args.values.note) provenanceLines.push(` * Generated for: ${args.values.note}`);
provenanceLines.push(` * Surface: ${stats}.`);
if (args.values["docs-url"]) provenanceLines.push(` * API reference: ${args.values["docs-url"]}`);
const provenance = [" *", ...provenanceLines].join("\n");

const generatedBlock = memberLines.join("\n");
const instanceBlock = instanceInterfaces.join("\n\n");
// Replace the whole placeholder line (whatever its indentation) so the first
// generated line does not inherit the placeholder's own leading spaces.
let output = template.replace(/^[ \t]*\/\* @GENERATED_MEMBERS@ \*\/[ \t]*$/m, generatedBlock);
output = output.replace(
  "export interface CvModule {",
  `${instanceBlock ? `${instanceBlock}\n\n` : ""}export interface CvModule {`,
);
output = output.replace(" * @GENERATED_PROVENANCE@", provenance);
writeFileSync(outPath, output);
console.log(
  `Generated ${outPath}: ${stats} from ${artifactPath} (curated: ${curatedNames.length} classes)`,
);
