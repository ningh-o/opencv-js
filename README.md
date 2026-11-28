# opencv-js

Self-built [OpenCV.js](https://docs.opencv.org/) builds for recent OpenCV releases, published to npm as [`@ningh-o/opencv-js`](https://www.npmjs.com/package/@ningh-o/opencv-js). Everything is built and published by GitHub Actions.

The official project stopped shipping the unscoped `opencv-js` npm package in 2017, so recent OpenCV versions were only available as manual downloads from docs.opencv.org. This repository builds OpenCV.js from source with Emscripten for every maintained OpenCV version and publishes the result to npm.

## Install

```bash
npm install @ningh-o/opencv-js               # newest build
npm install @ningh-o/opencv-js@5.1.0         # a specific OpenCV version
npm install @ningh-o/opencv-js@5.1.0-default.1  # a republished build of 5.1.0 (older builds carry variant suffixes)
```

```js
import cvModule from "@ningh-o/opencv-js";
// The package exports a Promise that resolves to the initialized module:
const cv = await cvModule;
console.log(cv.getBuildInformation());
```

CommonJS: `require("@ningh-o/opencv-js")` returns the same Promise:

```js
const cvModule = require("@ningh-o/opencv-js");
cvModule.then((cv) => console.log(cv.getBuildInformation()));
```

## Versions

- The version manifest ([versions.json](versions.json)) is append-only: seeded with 4.9.0–5.1.0 and extended automatically when OpenCV publishes new stable releases (checked weekly). Published npm versions are never removed.
- Older versions that need source fixes to compile take patch files under `patches/<version>/` (made by cloning the OpenCV tag, applying the fix, and saving the `git diff`); they are applied automatically before the build, and versions may also override `emsdk`/`cmakeOptions`/`buildFlags` in `versions.json`.
- Published npm versions are immutable. If the build recipe changes and a version needs republishing, set an explicit `npmVersion` override on its entry (e.g. `"npmVersion": "5.1.0-2"`) so the pipeline publishes the new build under a fresh version number.
- Builds target WebAssembly + SIMD. Every published build also has a GitHub Release (`v<opencv-version>`) with the raw artifact and SHA256 checksum.

> Legacy note: early releases included a tree-shaken `core` variant (`X.Y.Z-core.N`, core + imgproc only). It was retired when module-level pruning broke the OpenCV 5.x binding generator and the whitelist filter alone did not reduce the WebAssembly size. Those versions stay installable on npm.

## Automation

- **Build & Publish** (`.github/workflows/build.yml`): checks npm availability, builds every manifest version that is not published yet with Emscripten, runs a smoke test on the artifact, publishes to npm via OIDC trusted publishing, and attaches artifacts to per-version GitHub Releases.
- **Scheduled sync** (`.github/workflows/scheduled.yml`): runs weekly, adds new stable OpenCV releases to the manifest, and dispatches the build for missing npm versions.
- Failed builds open GitHub issues for follow-up.

## License

Apache-2.0 — the artifacts are built from the OpenCV sources.
