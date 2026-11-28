#!/usr/bin/env python3
"""Trim an OpenCV.js binding whitelist config to a subset of modules.

The upstream config (platforms/js/opencv_js.config.py) defines one dict per
module (core, imgproc, ...) and composes them into the `white_list` variable via
`white_list = makeWhiteList([core, imgproc, ...])`. makeWhiteList() itself is
provided by the JS bindings generator (modules/js/generator/embindgen.py), which
exec()s this config file in its own globals — so appending a new assignment at
the end of the file overrides the upstream one.

This script appends an override that recomposes `white_list` from the requested
modules only, which shrinks the generated JS binding surface — the C++-side
equivalent of "tree-shaking" for the WebAssembly build (unbound functions are
then eliminated by the linker).

Usage:
    python3 filter-config.py <source-config.py> <out-config.py> core,imgproc

Exit codes:
    0 — success
    1 — source config has an unsupported structure or misses requested modules
    2 — invalid usage
"""

import ast
import sys


def main() -> int:
    if len(sys.argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    src_path, out_path, modules_arg = sys.argv[1:4]
    modules = [m.strip() for m in modules_arg.split(",") if m.strip()]
    if not modules:
        print("ERROR: no modules requested", file=sys.stderr)
        return 2

    with open(src_path, "r", encoding="utf-8") as f:
        source = f.read()

    tree = ast.parse(source)
    dict_names = set()
    for node in tree.body:
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Dict):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    dict_names.add(target.id)

    missing = [m for m in modules if m not in dict_names]
    if missing:
        print(
            f"ERROR: module dicts not found in {src_path}: {missing}. "
            f"Available dicts: {sorted(dict_names)}",
            file=sys.stderr,
        )
        return 1
    # The upstream contract is that the file composes white_list through the
    # generator-provided makeWhiteList(). Anything else is a structural change
    # in OpenCV that this script has not been validated against.
    if "white_list = makeWhiteList(" not in source:
        print(
            f"ERROR: {src_path} does not compose white_list via makeWhiteList(...) "
            "— unsupported config layout, file an issue to update scripts/filter-config.py",
            file=sys.stderr,
        )
        return 1

    override = (
        "\n\n"
        "# --- Added by scripts/filter-config.py: trimmed white_list override ---\n"
        f"white_list = makeWhiteList([{', '.join(modules)}])\n"
    )
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(source)
        f.write(override)
    print(f"Wrote {out_path} with white_list limited to: {', '.join(modules)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
