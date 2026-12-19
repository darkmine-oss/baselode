# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Tool UI payload versions and upgrades, matching ``versions.js``."""

import pytest

import baselode.tool_ui.validation
import baselode.tool_ui.versions

versions = baselode.tool_ui.versions
SCATTER = {"id": "xy", "rows": [{"au": 1, "ag": 2}], "xProp": "au", "yProp": "ag"}


def test_a_payload_without_a_version_is_current():
    assert versions.result_version() == 1
    assert versions.upgrade_tool_ui_payload("scatter-plot", SCATTER) is SCATTER
    assert baselode.tool_ui.validation.validate_tool_ui_payload("scatter-plot", SCATTER) == []
    assert baselode.tool_ui.validation.validate_tool_ui_payload("scatter-plot", {**SCATTER, "version": 1}) == []


def test_a_newer_or_malformed_version_is_rejected():
    issues = baselode.tool_ui.validation.validate_tool_ui_payload("scatter-plot", {**SCATTER, "version": 2})
    assert [issue["path"] for issue in issues] == ["version"]
    assert "newer payload format" in issues[0]["message"]
    for version in (0, 1.5, "1", True):
        assert baselode.tool_ui.validation.validate_tool_ui_payload("scatter-plot", {**SCATTER, "version": version})


def test_unknown_kind():
    with pytest.raises(ValueError):
        versions.upgrade_tool_ui_payload("pie-chart", SCATTER)


def test_steps_run_from_the_saved_version_for_that_kind_only():
    # A simulated v1 -> v2 -> v3 history, as in toolUiVersions.test.js.
    def rename_x_prop(payload):
        payload = dict(payload)
        payload["x"] = payload.pop("xProp")
        return payload

    def rename_x(payload):
        payload = dict(payload)
        payload["xColumn"] = payload.pop("x")
        return payload

    steps = {"scatter-plot": {1: rename_x_prop, 2: rename_x}}
    v1 = {"id": "xy", "rows": [], "xProp": "au"}
    upgraded = {"id": "xy", "rows": [], "xColumn": "au", "version": 3}
    assert versions._upgrade_with("scatter-plot", v1, steps, 3) == upgraded
    assert v1 == {"id": "xy", "rows": [], "xProp": "au"}
    assert versions._upgrade_with("scatter-plot", {"id": "xy", "rows": [], "x": "au", "version": 2}, steps, 3) == upgraded
    assert versions._upgrade_with("histogram-plot", {"id": "h", "rows": []}, steps, 3) == {"id": "h", "rows": [], "version": 3}
    for payload in (upgraded, {**upgraded, "version": 4}, {**upgraded, "version": "1"}, {**upgraded, "version": True}):
        assert versions._upgrade_with("scatter-plot", payload, steps, 3) is payload
    assert versions._upgrade_with("scatter-plot", None, steps, 3) is None
    # 1.0 and 1 are the same JSON number, as in JavaScript.
    assert versions._upgrade_with("scatter-plot", {**v1, "version": 1.0}, steps, 3) == upgraded
