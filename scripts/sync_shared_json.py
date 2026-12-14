# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Copy the shared geophysics JSON from the Python package to the JS package.

``python/src/baselode/geophysics/*.json`` is the canonical copy of every
descriptor and colour-scale file both packages ship.  The JavaScript package
bundles byte-identical copies in ``javascript/packages/baselode/src/data``.
Edit the Python copy, then run::

    python scripts/sync_shared_json.py          # copy changed files across
    python scripts/sync_shared_json.py --check  # list differences, exit 1 if any

``test/test_shared_json.py`` fails while the copies differ.
"""

import argparse
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
CANONICAL = ROOT / "python" / "src" / "baselode" / "geophysics"
JS_COPY = ROOT / "javascript" / "packages" / "baselode" / "src" / "data"


def shared_files():
    """Return the canonical JSON files, sorted by name.

    Returns
    -------
    list of pathlib.Path
    """
    return sorted(CANONICAL.glob("*.json"))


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


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="report differences without copying")
    args = parser.parse_args(argv)
    stale = stale_copies()
    if args.check:
        for name in stale:
            print(f"out of sync: {name}")
        return 1 if stale else 0
    for name in stale:
        shutil.copyfile(CANONICAL / name, JS_COPY / name)
        print(f"copied {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
