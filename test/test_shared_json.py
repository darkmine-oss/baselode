# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""The script that keeps the JS package's copies of the shared JSON in step.

The canonical files are ``python/src/baselode/geophysics/*.json`` and
``python/src/baselode/baselode_style.json``; run
``python scripts/sync_shared_json.py`` after editing one. Its ``--check``
fails when a copy differs or is missing, or when the JS package keeps a
geophysics file with no canonical source.
"""

import pathlib
import runpy

ROOT = pathlib.Path(__file__).resolve().parent.parent


def test_js_copies_match_the_python_sources(capsys):
    script = runpy.run_path(str(ROOT / "scripts" / "sync_shared_json.py"))
    status = script["main"](["--check"])
    assert status == 0, capsys.readouterr().out + "\nRun python scripts/sync_shared_json.py"


def test_sync_script_check_reports_drift_and_orphans(tmp_path, monkeypatch, capsys):
    script = runpy.run_path(str(ROOT / "scripts" / "sync_shared_json.py"))
    canonical = tmp_path / "py"
    js_copy = tmp_path / "js"
    canonical.mkdir()
    js_copy.mkdir()
    (canonical / "geophysics_a.json").write_text('{"a": 1}')
    (js_copy / "geophysics_a.json").write_text('{"a": 1}')
    style = tmp_path / "baselode_style.json"
    style.write_text('{"s": 1}')
    (js_copy / "baselode_style.json").write_text('{"s": 1}')
    (js_copy / "baselode_schemas.json").write_text("{}")
    main = script["main"]
    main.__globals__.update(CANONICAL=canonical, STYLE=style, JS_COPY=js_copy, ROOT=tmp_path)
    assert main(["--check"]) == 0
    (js_copy / "geophysics_retired.json").write_text("{}")
    assert main(["--check"]) == 1
    assert "geophysics_retired.json" in capsys.readouterr().out
    (js_copy / "geophysics_retired.json").unlink()
    (canonical / "geophysics_a.json").write_text('{"a": 2}')
    assert main(["--check"]) == 1
    assert main([]) == 0
    assert (js_copy / "geophysics_a.json").read_text() == '{"a": 2}'
    style.write_text('{"s": 2}')
    assert main([]) == 0
    assert (js_copy / "baselode_style.json").read_text() == '{"s": 2}'
    capsys.readouterr()
    (canonical / "geophysics_a.json").write_text('{"a": ')
    assert main(["--check"]) == 1
    assert main([]) == 1
    assert "not valid JSON: geophysics_a.json" in capsys.readouterr().out
    assert (js_copy / "geophysics_a.json").read_text() == '{"a": 2}'
    for constant in ("NaN", "Infinity", "-Infinity"):
        (canonical / "geophysics_a.json").write_text('{"a": %s}' % constant)
        assert main(["--check"]) == 1
    assert (js_copy / "geophysics_a.json").read_text() == '{"a": 2}'
