# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""The JS package ships byte-identical copies of the shared geophysics JSON.

The canonical files live in ``python/src/baselode/geophysics``; run
``python scripts/sync_shared_json.py`` after editing one.
"""

import json
import pathlib
import runpy

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
CANONICAL = ROOT / "python" / "src" / "baselode" / "geophysics"
JS_COPY = ROOT / "javascript" / "packages" / "baselode" / "src" / "data"
SHARED = sorted(path.name for path in CANONICAL.glob("*.json"))

# JSON the JS package keeps that is not a shared geophysics file.
JS_ONLY = {"baselode_schemas.json"}


def test_canonical_folder_is_populated():
    assert len(SHARED) >= 39
    assert "geophysics_color_scales.json" in SHARED


@pytest.mark.parametrize("name", SHARED)
def test_js_copy_is_byte_identical(name):
    source = (CANONICAL / name).read_bytes()
    json.loads(source)
    copy = JS_COPY / name
    assert copy.exists(), f"{name} is missing from the JS package; run python scripts/sync_shared_json.py"
    assert copy.read_bytes() == source, f"{name} differs between packages; edit the Python copy and run python scripts/sync_shared_json.py"


def test_js_has_no_unshared_geophysics_json():
    js_names = {path.name for path in JS_COPY.glob("*.json")}
    assert js_names - set(SHARED) - JS_ONLY == set()


def test_sync_script_check_reports_drift_and_orphans(tmp_path, monkeypatch, capsys):
    script = runpy.run_path(str(ROOT / "scripts" / "sync_shared_json.py"))
    canonical = tmp_path / "py"
    js_copy = tmp_path / "js"
    canonical.mkdir()
    js_copy.mkdir()
    (canonical / "geophysics_a.json").write_text('{"a": 1}')
    (js_copy / "geophysics_a.json").write_text('{"a": 1}')
    (js_copy / "baselode_schemas.json").write_text("{}")
    main = script["main"]
    main.__globals__.update(CANONICAL=canonical, JS_COPY=js_copy, ROOT=tmp_path)
    assert main(["--check"]) == 0
    (js_copy / "geophysics_retired.json").write_text("{}")
    assert main(["--check"]) == 1
    assert "geophysics_retired.json" in capsys.readouterr().out
    (js_copy / "geophysics_retired.json").unlink()
    (canonical / "geophysics_a.json").write_text('{"a": 2}')
    assert main(["--check"]) == 1
    assert main([]) == 0
    assert (js_copy / "geophysics_a.json").read_text() == '{"a": 2}'
