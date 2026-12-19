# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Copy the shared JSON from the Python package to the JS package.

``python/src/baselode/geophysics/*.json`` is the canonical copy of every
geophysics descriptor and colour-scale file both packages ship, and
``python/src/baselode/baselode_style.json`` the canonical chart style
(palettes, colorway, Plotly templates).  The JavaScript package bundles
byte-identical copies in ``javascript/packages/baselode/src/data``.
Edit the Python copy, then run::

    python scripts/sync_shared_json.py          # copy changed files across
    python scripts/sync_shared_json.py --check  # list differences, exit 1 if any

``test/test_shared_json.py`` fails while the copies differ.
"""

import argparse
import json
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
CANONICAL = ROOT / "python" / "src" / "baselode" / "geophysics"
STYLE = ROOT / "python" / "src" / "baselode" / "baselode_style.json"
JS_COPY = ROOT / "javascript" / "packages" / "baselode" / "src" / "data"
# JSON the JS package keeps that is not a shared geophysics file.
JS_ONLY = {"baselode_schemas.json"}


def shared_files():
    """Return the canonical JSON files, sorted by name.

    Returns
    -------
    list of pathlib.Path
    """
    return sorted([*CANONICAL.glob("*.json"), STYLE], key=lambda path: path.name)


def stale_copies():
    """Return the names of JS copies that are missing or differ from canonical.

    Returns
    -------
    list of str
    """
    stale = []
    for source in shared_files():
        target = JS_COPY / source.name
        if not target.exists() or target.read_bytes() != source.read_bytes():
            stale.append(source.name)
    return stale


def _reject_constant(name):
    raise ValueError(f"{name} is not valid JSON")


def invalid_sources():
    """Return the canonical files that are not valid JSON, with the error.

    Returns
    -------
    list of str
        ``"name: error"`` for each file that fails to parse.
    """
    invalid = []
    for source in shared_files():
        try:
            # NaN and Infinity parse in Python but not in JavaScript.
            json.loads(source.read_bytes(), parse_constant=_reject_constant)
        except ValueError as error:
            invalid.append(f"{source.name}: {error}")
    return invalid


def orphaned_copies():
    """Return the names of JS JSON files with no canonical copy.

    These are left behind when a canonical file is renamed or removed; the
    script reports them but never deletes them.

    Returns
    -------
    list of str
    """
    canonical = {path.name for path in shared_files()}
    return sorted(
        path.name for path in JS_COPY.glob("*.json")
        if path.name not in canonical and path.name not in JS_ONLY
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="report differences without copying")
    args = parser.parse_args(argv)
    invalid = invalid_sources()
    for problem in invalid:
        print(f"not valid JSON: {problem}")
    if invalid:
        return 1
    stale = stale_copies()
    orphaned = orphaned_copies()
    for name in orphaned:
        print(f"no canonical copy (remove it from the JS package or add it to {CANONICAL.relative_to(ROOT)}): {name}")
    if args.check:
        for name in stale:
            print(f"out of sync: {name}")
        return 1 if stale or orphaned else 0
    sources = {path.name: path for path in shared_files()}
    for name in stale:
        shutil.copyfile(sources[name], JS_COPY / name)
        print(f"copied {name}")
    return 1 if orphaned else 0


if __name__ == "__main__":
    sys.exit(main())
