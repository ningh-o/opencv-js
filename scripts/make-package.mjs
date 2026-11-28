#!/usr/bin/env node
// make-package.mjs — Assemble the npm package directory for one build result.
//
// Copies the built opencv.js artifact plus the OpenCV LICENSE into the output
// directory and generates package.json / README.md for publishing.

import { copyFileSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const args = parseArgs({
  options: {
    version: { type: "string" },
    name: { type: "string", default: "opencv-js" },
    "npm-version": { type: "string" },
    "build-dir": { type: "string", default: "build_js/bin" },
    "opencv-dir": { type: "string", default: "opencv" },
    "repository-url": { type: "string", default: "" },
    out: { type: "string", default: "dist" },
  },
});

const values = args.values;
for (const key of ["version", "npm-version"]) {
  if (!values[key]) {
    console.error(`ERROR: --${key} is required`);
    process.exit(2);
  }
}

const artifact = `${values["build-dir"]}/opencv.js`;
let size;
try {
  size = statSync(artifact).size;
} catch {
  console.error(`ERROR: build artifact not found: ${artifact}`);
  process.exit(1);
}
// A real OpenCV.js WebAssembly bundle is several MB; a tiny file means the
// build silently produced something wrong, so fail before publishing.
if (size < 1024 * 1024) {
  console.error(`ERROR: build artifact ${artifact} is suspiciously small (${size} bytes)`);
  process.exit(1);
}

const outDir = values.out;
mkdirSync(outDir, { recursive: true });
copyFileSync(artifact, `${outDir}/opencv.js`);
try {
  copyFileSync(`${values["opencv-dir"]}/LICENSE`, `${outDir}/LICENSE`);
} catch {
  // The OpenCV checkout always contains LICENSE in CI; keep going if absent so
  // the script remains usable for local dry runs.
}

const repoUrl = values["repository-url"] || "https://github.com/ningh-o/opencv-js";

const packageJson = {
  name: values.name,
  version: values["npm-version"],
  description: `OpenCV.js ${values.version} — WebAssembly build of OpenCV for JavaScript`,
  main: "./opencv.js",
  types: "./index.d.ts",
  files: ["opencv.js", "index.d.ts", "LICENSE", "README.md"],
  keywords: ["opencv", "computer-vision", "wasm", "webassembly", "emscripten", "image-processing"],
  license: "Apache-2.0",
  repository: { type: "git", url: `git+${repoUrl}.git` },
  homepage: repoUrl,
  bugs: `${repoUrl}/issues`,
};
// Write package.json BEFORE generating types: gen-types loads dist/opencv.js
// and Node picks the module format from the nearest package.json — with none,
// it would inherit the repo root's "type": "module" and load the sloppy-mode
// UMD artifact as strict ESM, which throws.
writeFileSync(`${outDir}/package.json`, `${JSON.stringify(packageJson, null, 2)}\n`);
// Generate index.d.ts from THIS artifact so the declarations can never drift
// from what is being published.
const genTypesPath = fileURLToPath(new URL("./gen-types.mjs", import.meta.url));
execFileSync(
  process.execPath,
  [
    genTypesPath,
    "--dir",
    outDir,
    "--note",
    `${values.name}@${values["npm-version"]}`,
    "--docs-url",
    `https://docs.opencv.org/${values.version}/`,
  ],
  { stdio: "inherit" },
);

const readme = `# ${values.name}

Self-built [OpenCV.js](https://docs.opencv.org/${values.version}/) ${values.version}, packaged for npm by the [opencv-js build pipeline](${repoUrl}).

## Usage

\`\`\`js
import cvModule from "${values.name}";
// The package exports a Promise that resolves to the initialized module:
const cv = await cvModule;
console.log(cv.getBuildInformation());
\`\`\`

CommonJS: \`require("${values.name}")\` returns the same Promise:

\`\`\`js
const cvModule = require("${values.name}");
cvModule.then((cv) => console.log(cv.getBuildInformation()));
\`\`\`

- OpenCV version: **${values.version}**
- Built with Emscripten from the official OpenCV sources (WebAssembly + SIMD).
- TypeScript declarations included (\`index.d.ts\`).
- License: Apache-2.0 (see LICENSE).
`;
writeFileSync(`${outDir}/README.md`, readme);

console.log(
  `Packaged ${values["npm-version"]} into ${outDir} (opencv.js: ${(size / 1024 / 1024).toFixed(1)} MB)`,
);
