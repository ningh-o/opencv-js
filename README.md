# opencv-js

Self-built [OpenCV.js](https://docs.opencv.org/) builds for recent OpenCV releases, published to npm as [`@ningh-o/opencv-js`](https://www.npmjs.com/package/@ningh-o/opencv-js). Everything is built and published by GitHub Actions.

The official project stopped shipping the unscoped `opencv-js` npm package in 2017, so recent OpenCV versions were only available as manual downloads from docs.opencv.org. This repository builds OpenCV.js from source with Emscripten for every maintained OpenCV version and publishes the result to npm.

## Install

```bash
npm install @ningh-o/opencv-js               # newest build, official default module set
npm install @ningh-o/opencv-js@5.1.0         # a specific OpenCV version (default variant)
npm install @ningh-o/opencv-js@core          # newest tree-shaken core build
npm install @ningh-o/opencv-js@4.14.0-core.0 # a specific version of the core variant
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

## Versions and variants

- The version manifest ([versions.json](versions.json)) is append-only: seeded with 4.9.0–5.1.0 and extended automatically when OpenCV publishes new stable releases (checked weekly). Published npm versions are never removed.
- Two build variants ([variants.json](variants.json)):

  | Variant | npm version | dist-tag | Modules |
  | --- | --- | --- | --- |
  | `default` | `X.Y.Z` | `latest` | official default set (core, imgproc, objdetect, video, dnn, features2d, photo, calib3d) |
  | `core` | `X.Y.Z-core.0` | `core` | core + imgproc only, a much smaller bundle |

  Tree-shaking for WebAssembly happens at build time: whole modules are pruned via CMake options and the JS binding whitelist is filtered to the kept modules, letting the linker drop the rest.
- Older versions that need source fixes to compile take patch files under `patches/<version>/` (made by cloning the OpenCV tag, applying the fix, and saving the `git diff`); they are applied automatically before the build, and versions may also override `emsdk`/`cmakeOptions`/`buildFlags` in `versions.json`.
- Published npm versions are immutable. When the build recipe changes, `npmRevision` in `variants.json` is bumped and the affected variants are republished under revision-suffixed versions (`X.Y.Z-default.N` / `X.Y.Z-core.N`); dist-tags always converge on the highest version of each family.

- Builds target WebAssembly + SIMD. Every published build also has a GitHub Release (`v<opencv-version>`) with the raw artifacts and SHA256 checksums.

## Automation

- **Build & Publish** (`.github/workflows/build.yml`): checks npm availability, builds every (version, variant) pair that is not published yet with Emscripten, publishes to npm via OIDC trusted publishing, and attaches artifacts to per-version GitHub Releases.
- **Scheduled sync** (`.github/workflows/scheduled.yml`): runs weekly, adds new stable OpenCV releases to the manifest, and dispatches the build for missing npm versions.
- Failed builds open GitHub issues for follow-up.

## License

Apache-2.0 — the artifacts are built from the OpenCV sources.
