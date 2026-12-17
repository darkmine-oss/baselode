# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Regenerate the Python copy of the Tool UI tool definitions.

The JavaScript zod schemas in ``javascript/packages/baselode/src/tool-ui``
are the canonical Tool UI contract.  ``python/src/baselode/tool_ui/
tool_ui_definitions.json`` is generated from them (tool names, model
descriptions and JSON Schemas).  After changing a schema, run::

    python scripts/sync_tool_ui_definitions.py          # rewrite the file
    python scripts/sync_tool_ui_definitions.py --check  # exit 1 if it is stale

Needs Node and the JS package's dependencies (``npm ci``).
``test/test_tool_ui.py`` fails while the file is stale.
"""

import argparse
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
JS_PACKAGE = ROOT / "javascript" / "packages" / "baselode"
SCRIPT = ROOT / "test" / "data" / "tool_ui_parity.mjs"
TARGET = ROOT / "python" / "src" / "baselode" / "tool_ui" / "tool_ui_definitions.json"


def generate():
    """Return the definitions file the JS schemas produce now.

    Returns
    -------
    bytes
    """
    with tempfile.TemporaryDirectory() as folder:
        output = pathlib.Path(folder) / "tool_ui_definitions.json"
        subprocess.run(
            ["node", str(SCRIPT), "definitions", str(output)],
            cwd=JS_PACKAGE, check=True, capture_output=True, text=True,
        )
        return output.read_bytes()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="report a stale file without rewriting it")
    args = parser.parse_args(argv)
    current = generate()
    stale = not TARGET.exists() or TARGET.read_bytes() != current
    if args.check:
        if stale:
            print(f"{TARGET.relative_to(ROOT)} is stale; run python scripts/sync_tool_ui_definitions.py")
            return 1
        print("Tool UI definitions are up to date.")
        return 0
    if stale:
        TARGET.write_bytes(current)
        print(f"Wrote {TARGET.relative_to(ROOT)}")
    else:
        print("Tool UI definitions are up to date.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
