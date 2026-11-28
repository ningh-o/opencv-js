#!/usr/bin/env bash
# build.sh — Build OpenCV.js for a single OpenCV version. CI-only:
# requires an activated Emscripten SDK under ./emsdk and the OpenCV source under ./opencv.
#
# Inputs (environment variables):
#   OPENCV_VERSION      (required) OpenCV tag to build, e.g. 5.1.0
#   EXTRA_CMAKE_OPTIONS extra -D... options, space separated (per-version overrides)
#   EXTRA_BUILD_FLAGS   extra Emscripten build flags (per-version overrides)
#   BUILD_DIR           CMake/build output directory (default: build_js)
#   CMAKE_CXX_STANDARD  C++ standard for the build (default: 17, required by emsdk 4.x)
set -euo pipefail

root="$(pwd)"

OPENCV_VERSION="${OPENCV_VERSION:?OPENCV_VERSION is required}"
EXTRA_CMAKE_OPTIONS="${EXTRA_CMAKE_OPTIONS:-}"
EXTRA_BUILD_FLAGS="${EXTRA_BUILD_FLAGS:-}"
BUILD_DIR="${BUILD_DIR:-build_js}"
CXX_STANDARD="${CMAKE_CXX_STANDARD:-17}"

# build_js.py locates the toolchain via the EMSCRIPTEN env var (4.x) or the EMSDK
# env var (5.x). Export both explicitly so the script works with every supported
# OpenCV version, regardless of what emsdk_env.sh sets.
export EMSDK="$root/emsdk"
export EMSCRIPTEN="$EMSDK/upstream/emscripten"
# shellcheck disable=SC1091
source "$EMSDK/emsdk_env.sh"

BUILD_ARGS=(
  "$BUILD_DIR"
  --build_wasm
  --simd
  --cmake_option="-DCMAKE_CXX_STANDARD=$CXX_STANDARD"
  # Bindings cover the official default module set (the upstream whitelist).
  --config "$root/opencv/platforms/js/opencv_js.config.py"
)

# Per-version overrides (versions.json), e.g. to tune a version that fails with
# the default flags. Appended last so they take precedence.
if [ -n "$EXTRA_CMAKE_OPTIONS" ]; then
  IFS=' ' read -ra cmake_options <<< "$EXTRA_CMAKE_OPTIONS"
  for option in "${cmake_options[@]}"; do
    [ -n "$option" ] && BUILD_ARGS+=(--cmake_option="$option")
  done
fi
if [ -n "$EXTRA_BUILD_FLAGS" ]; then
  BUILD_ARGS+=(--build_flags="$EXTRA_BUILD_FLAGS")
fi

# Older OpenCV versions call the deprecated wasm_simd128.h macro aliases, and
# clang emits a deprecation pragma for every use: the diagnostic flood dominates
# job logs (hundreds of MB) and bloats compiler memory. The header gates these
# pragmas on __DEPRECATED, so undefine it; real errors are unaffected.
# NOTE the trailing space: OpenCV 4.9-4.10 concatenate build_flags with the next
# flag without a separator (fixed upstream in 4.11), so without it the flag
# glues to '-s EXPORTED_FUNCTIONS=...' and breaks every configure test.
BUILD_ARGS+=(--build_flags="-U__DEPRECATED ")

# Apply per-version source patches (patches/<version>/*.patch), when present.
# These carry fixes that an old OpenCV tag needs in order to compile with the
# pinned Emscripten version. A patch that no longer applies fails the build.
patch_dir="$root/patches/$OPENCV_VERSION"
if [ -d "$patch_dir" ]; then
  shopt -s nullglob
  for patch_file in "$patch_dir"/*.patch; do
    echo "Applying patch: $patch_file"
    git -C "$root/opencv" apply --whitespace=nowarn "$patch_file"
  done
  shopt -u nullglob
fi

echo "Build command: python3 opencv/platforms/js/build_js.py ${BUILD_ARGS[*]}"
python3 "$root/opencv/platforms/js/build_js.py" "${BUILD_ARGS[@]}"

output="$BUILD_DIR/bin/opencv.js"
if [ ! -s "$output" ]; then
  echo "ERROR: $output is missing or empty — build did not produce an artifact" >&2
  exit 1
fi
ls -lh "$output"
echo "opencv.js sha256: $(sha256sum "$output" | cut -d' ' -f1)"
