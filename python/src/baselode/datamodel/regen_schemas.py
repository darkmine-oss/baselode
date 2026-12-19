# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Darkmine Pty Ltd

"""Regenerate the committed ``baselode_schemas.json`` files.

Run via::

    python -m baselode.datamodel.regen_schemas

Writes the combined JSON Schema document to
``javascript/packages/baselode/src/data/baselode_schemas.json``, bundled
into the JS package so the loader can ship the schemas to the browser
without a network fetch.  It is the one committed copy: the Python package
generates the same document on demand (``render``).

Besides the table schemas, the document carries a ``columns`` section
with the column contract both packages share: the default source-column
aliases, the columns hidden from strip logs, the comment column names and
the strip-log chart options.  The JS package reads these from the bundled
copy instead of keeping its own.

A parity test asserts that the committed copy matches the generator's
current output bit-for-bit — a failure there means someone edited the
JSON by hand or forgot to run the regen after touching a
``BASELODE_DATA_MODEL_*`` dict.
"""

import json
import sys
from pathlib import Path

import baselode.drill.columns
import baselode.drill.data
from baselode.datamodel.schemas import to_json_schema_all

# Baselode-specific filesystem markers that prove we're inside a
# source checkout (and not, say, an installed wheel under
# site-packages).  Both must exist at the same parent for us to call
# that parent the repo root.
_REPO_MARKERS = (
    Path("test") / "data" / "parity_contract.json",
    Path("javascript") / "packages" / "baselode" / "src" / "data",
)


def _find_repo_root(start):
    """Walk upward from *start* looking for a baselode source checkout.

    Raises ``RuntimeError`` with a clear message when no parent
    contains every marker in :data:`_REPO_MARKERS` — i.e. when the
    module is being run from an installed wheel rather than the repo.
    """
    for candidate in (start, *start.parents):
        if all((candidate / marker).exists() for marker in _REPO_MARKERS):
            return candidate
    raise RuntimeError(
        "baselode.datamodel.regen_schemas must be run from a source "
        "checkout of the baselode repo — none of the parent "
        f"directories of {start} contain the expected markers "
        f"({', '.join(str(m) for m in _REPO_MARKERS)}).  Clone the "
        "repo from https://github.com/darkmine-oss/baselode and run "
        "the regen from there."
    )


# Lazily resolved at import time; safe because both the parity test
# and the entrypoint script always run from inside the checkout.  If
# an installed-wheel caller imports this module, the error fires
# immediately with the explanation above rather than silently writing
# into site-packages.
_REPO_ROOT = _find_repo_root(Path(__file__).resolve().parent)
JS_OUT_PATH = (
    _REPO_ROOT / "javascript" / "packages" / "baselode" / "src" / "data" / "baselode_schemas.json"
)


def column_contract():
    """Return the column contract shared by the Python and JS packages.

    Returns
    -------
    dict
        ``column_map`` (canonical column -> source aliases, in definition
        order), ``hidden_columns`` and ``comment_column_names`` (sorted
        lowercase names) and ``chart_options`` (display type -> chart
        options).
    """
    return {
        "description": (
            "Column contract shared by the Python and JavaScript packages.  "
            "Generated from baselode.drill.data.DEFAULT_COLUMN_MAP and "
            "baselode.drill.columns; do not edit by hand."
        ),
        "column_map": {key: list(aliases) for key, aliases in baselode.drill.data.DEFAULT_COLUMN_MAP.items()},
        "hidden_columns": sorted(baselode.drill.columns.HIDDEN_COLUMNS),
        "comment_column_names": sorted(baselode.drill.columns.COMMENT_COLUMN_NAMES),
        "chart_options": baselode.drill.columns.CHART_OPTIONS,
    }


def render():
    """Render the combined schema document as a stable JSON string."""
    doc = to_json_schema_all()
    doc["columns"] = column_contract()
    # ``ensure_ascii=False`` so unit symbols (°, …) stay as-is if any
    # are added later.  Trailing newline keeps git's "no newline at
    # end of file" warning silent.
    return json.dumps(doc, indent=2, ensure_ascii=False, sort_keys=False) + "\n"


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


def main(argv=None):
    """Write the schema file, or with ``--check`` report whether it is current.

    Returns 0, or 1 when ``--check`` finds the committed file out of date.
    """
    args = sys.argv[1:] if argv is None else argv
    text = render()
    if "--check" in args:
        committed = JS_OUT_PATH.read_text(encoding="utf-8") if JS_OUT_PATH.exists() else None
        if committed == text:
            print(f"{JS_OUT_PATH.relative_to(_REPO_ROOT)} is up to date")
            return 0
        print(
            f"{JS_OUT_PATH.relative_to(_REPO_ROOT)} is out of date: "
            "run `python -m baselode.datamodel.regen_schemas` and commit the result"
        )
        return 1
    write(JS_OUT_PATH, text)
    print(f"wrote {JS_OUT_PATH.relative_to(_REPO_ROOT)} ({len(text)} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
