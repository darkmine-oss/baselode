# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Recommended Tool UI sizes, and the sampling and merging that meet them.

The Python helpers must pick exactly the rows the JavaScript helpers pick,
so the parity tests run both on the same input.
"""

import json
import warnings

import numpy as np
import pandas as pd
import pytest

import baselode.geophysics.raster
import baselode.tool_ui.builders
import baselode.tool_ui.definitions
import baselode.tool_ui.limits
import js_parity


def js_limits(request, tmp_path):
    """Run the JS sampling and merging on ``request``; return its answers."""
    source = tmp_path / "baselode.tool_ui.limits.json"
    target = tmp_path / "limits-out.json"
    source.write_text(json.dumps(request), encoding="utf-8")
    js_parity.run_script("tool_ui_parity.mjs", "limits", source, target)
    return json.loads(target.read_text(encoding="utf-8"))


def as_floats(value):
    return json.loads(json.dumps(value), parse_int=float)


def merge_cases():
    rng = np.random.default_rng(840)
    intervals = []
    top = 0.0
    for index in range(97):
        length = float(rng.choice([0.5, 1.0, 1.5, 2.0]))
        point = {
            "hole_id": "H1",
            "from": top,
            "to": top + length,
            "cu_ppm": None if index % 7 == 0 else float(round(rng.lognormal(3, 1), 3)),
            "lith": ["BIF", "SHL", "DOL", ""][index % 4] if index % 11 else None,
            "code": [1, True, "1", 2][index % 4],
            "comments": "note" if index % 13 == 0 else None,
        }
        intervals.append(point)
        top += length
    shuffled = [intervals[i] for i in rng.permutation(len(intervals))]
    depths = [{"depth": float(i) / 4, "gamma": float(i % 9), "unit": "A" if i % 3 else "B"}
              for i in range(50)]
    mixed = [{"from": 0, "to": 1, "au": 1}, {"depth": 0.5, "au": 3}, {"au": 9},
             {"from": 2, "to": 2, "au": 5}, {"from": 3, "to": 5, "au": 2}]
    gapped = (
        [{"from": float(i), "to": i + 1.0, "au": float(i)} for i in range(10)]
        + [{"from": 50.0 + i, "to": 51.0 + i, "au": 2.0} for i in range(3)]
        + [{"from": 200.0, "to": 202.0, "au": 7.0}, {"au": 99.0}, {"from": 5.0, "au": 1.0}]
        + [{"depth": 120.0, "au": 4.0}, {"from": 130.0, "to": 130.0, "au": 6.0},
           {"from": 0.5, "depth": 10.0, "au": 8.0}, {"to": 300.0, "depth": 11.0, "au": 9.0}]
    )
    texts = ["1", " 12 ", "0x1A", "1_000", "Infinity", "", "  ", "-0", ".5", "1e3", "abc", "0b11"]
    numbers = [1e21, 1e-7, 0.000001, 100.0, 123456789012345680000.0, -2.5, 0.1, 1.0]
    renderer = (
        [{"samp_from": str(i), "samp_to": i + 1, "au": texts[i % len(texts)] if i % 2 else float(i),
          "code": numbers[i % len(numbers)] if i % 3 else ["BIF ", " BIF", True, "true"][i % 4]}
         for i in range(24)]
        + [{"md": 30.0 + i, "au": i} for i in range(6)]
        + [{"from": 5.0, "to": 3.0, "au": 100.0}, {"from": "", "to": "7", "md": "40", "au": 1.0}]
    )
    codes = [{"from": i, "to": i + 1 + (i % 3) * 2.5, "rock": [1, 2, 2, 3][i % 4],
              "lith": ["BIF", " NaN ", "null", "None", "SHL"][i % 5],
              "extra": {"a": i} if i % 2 else [i, i + 1]}
             for i in range(20)]
    return [
        {"points": intervals, "maxPoints": 10},
        {"points": shuffled, "maxPoints": 7},
        {"points": intervals, "maxPoints": 1},
        {"points": intervals, "maxPoints": 200},
        {"points": depths, "maxPoints": 6},
        {"points": mixed, "maxPoints": 3},
        {"points": codes, "maxPoints": 4, "categorical": ["rock", "missing"]},
        {"points": codes, "maxPoints": 3},
        {"points": gapped, "maxPoints": 6},
        {"points": gapped, "maxPoints": 4},
        {"points": renderer, "maxPoints": 3},
        {"points": renderer, "maxPoints": 2, "categorical": ["code"]},
        {"points": [{"from": i * 0.1, "to": i * 0.1 + 0.1, "au": float(i)} for i in range(10)], "maxPoints": 1},
    ]


def test_size_limits_cover_every_widget_and_are_fresh_copies():
    sizes = baselode.tool_ui.limits.size_limits()
    assert list(sizes) == baselode.tool_ui.definitions.widget_kinds()
    assert sizes["strip-log"] == {"points": 1000}
    assert sizes["geophysics-raster"] == {"cells": 40000}
    assert sizes["3d-scene"]["tracePoints"] == 20000
    assert all(sizes[kind] == {"rows": 2000} for kind in sizes if kind.endswith("-plot"))
    sizes["strip-log"]["points"] = 1
    assert baselode.tool_ui.limits.size_limits()["strip-log"]["points"] == 1000


def test_limits_appear_in_the_model_descriptions():
    schema = baselode.tool_ui.definitions.tool_ui_json_schema("scatter-plot")
    assert "at most 2,000 rows" in schema["properties"]["rows"]["description"]
    strip = baselode.tool_ui.definitions.tool_ui_json_schema("strip-log")
    assert "at most 1,000 rows" in strip["properties"]["hole"]["properties"]["points"]["description"]
    raster = [tool for tool in baselode.tool_ui.definitions.tool_definitions()
              if tool["kind"] == "geophysics-raster"][0]
    assert "40,000 cells" in raster["description"]


def test_sampling_matches_javascript(tmp_path):
    cases = [
        {"count": 10, "maxRows": 3, "seed": 0},
        {"count": 5000, "maxRows": 2000, "seed": 0},
        {"count": 5000, "maxRows": 2000, "seed": 99},
        {"count": 12345, "maxRows": 17, "seed": -4},
        {"count": 3, "maxRows": 5, "seed": 1},
        {"count": 0, "maxRows": 1, "seed": 0},
        {"count": 100, "maxRows": 99, "seed": 2 ** 40},
        {"count": 10, "maxRows": 3, "seed": 2 ** 53 - 1},
    ]
    expected = js_limits({"samples": cases}, tmp_path)["samples"]
    for case, picked in zip(cases, expected):
        ours = baselode.tool_ui.limits.sample_indexes(case["count"], case["maxRows"], case["seed"])
        assert ours == picked
        assert len(ours) == min(case["count"], case["maxRows"])
        assert ours == sorted(set(ours))


def test_sampling_spreads_over_the_rows():
    picked = baselode.tool_ui.limits.sample_indexes(100_000, 2000, seed=3)
    # About a fifth of the picks in each fifth of the rows.
    counts = np.histogram(picked, bins=5, range=(0, 100_000))[0]
    assert counts.min() > 300
    assert baselode.tool_ui.limits.sample_indexes(100_000, 2000, seed=3) == picked
    assert baselode.tool_ui.limits.sample_indexes(100_000, 2000, seed=4) != picked


def test_sample_rows_keeps_the_type_and_order():
    frame = pd.DataFrame({"x": range(50)}, index=[f"r{i}" for i in range(50)])
    sampled = baselode.tool_ui.limits.sample_rows(frame, 10, seed=5)
    assert isinstance(sampled, pd.DataFrame)
    assert list(sampled["x"]) == baselode.tool_ui.limits.sample_indexes(50, 10, seed=5)
    assert list(sampled.index) == [f"r{i}" for i in sampled["x"]]
    rows = [{"x": i} for i in range(50)]
    assert baselode.tool_ui.limits.sample_rows(rows, 10, seed=5) == [{"x": i} for i in sampled["x"]]
    assert baselode.tool_ui.limits.sample_rows(rows, 60) == rows


@pytest.mark.parametrize(
    "call",
    [
        lambda: baselode.tool_ui.limits.sample_indexes(10, 0),
        lambda: baselode.tool_ui.limits.sample_indexes(10, 2.5),
        lambda: baselode.tool_ui.limits.sample_indexes(10, True),
        lambda: baselode.tool_ui.limits.sample_indexes(-1, 2),
        lambda: baselode.tool_ui.limits.sample_indexes(10, 2, seed=1.5),
        lambda: baselode.tool_ui.limits.sample_indexes(10, 2, seed=2 ** 53),
        lambda: baselode.tool_ui.limits.merge_strip_log_points([{"from": 0, "to": 1}], 0),
    ],
)
def test_bad_sizes_raise(call):
    with pytest.raises(ValueError):
        call()


def test_bad_rows_raise():
    with pytest.raises(TypeError):
        baselode.tool_ui.limits.sample_rows("abc", 2)
    with pytest.raises(TypeError):
        baselode.tool_ui.limits.merge_strip_log_points([{"from": 0}, [1], {"from": 2}], 1)


def test_merging_matches_javascript(tmp_path):
    cases = merge_cases()
    expected = js_limits({"merges": cases}, tmp_path)["merges"]
    for case, merged in zip(cases, expected):
        ours = baselode.tool_ui.limits.merge_strip_log_points(
            case["points"], case["maxPoints"], categorical=case.get("categorical"),
        )
        # JS writes a large double such as 1.2e20 as integer digits; read both as floats.
        assert as_floats(ours) == as_floats(merged)


def test_merging_weights_numbers_by_length_and_categories_by_coverage():
    points = [
        {"from": 0, "to": 1, "cu": 10.0, "lith": "BIF", "hole_id": "H1"},
        {"from": 1, "to": 4, "cu": 2.0, "lith": "SHL", "hole_id": "H1"},
        {"from": 4, "to": 5, "cu": None, "lith": "BIF", "hole_id": "H1"},
        {"from": 5, "to": 6, "cu": 1.0, "lith": "SHL", "hole_id": "H1"},
    ]
    merged = baselode.tool_ui.limits.merge_strip_log_points(points, 1)
    assert merged == [{
        "from": 0, "to": 6,
        "cu": (10.0 * 1 + 2.0 * 3 + 1.0 * 1) / 5,
        "lith": "SHL",
        "hole_id": "H1",
    }]
    assert baselode.tool_ui.limits.merge_strip_log_points(points, 4) == points
    assert baselode.tool_ui.limits.merge_strip_log_points(points, 4) is not points


def test_merging_sorts_by_depth_and_keeps_true_apart_from_one():
    points = [{"depth": 3.0, "flag": True}, {"depth": 1.0, "flag": 1}, {"depth": 2.0, "flag": 1}]
    assert baselode.tool_ui.limits.merge_strip_log_points(points, 1) == [{"depth": 2.0, "flag": 1}]


def test_merging_keeps_numeric_codes_whole_and_skips_missing_categories():
    points = [
        {"from": 0, "to": 1, "rock": 1, "lith": "BIF"},
        {"from": 1, "to": 3, "rock": 2, "lith": "nan"},
        {"from": 3, "to": 3.5, "rock": 1, "lith": " NULL "},
    ]
    merged = baselode.tool_ui.limits.merge_strip_log_points(points, 1, categorical=["rock"])
    assert merged == [{"from": 0, "to": 3.5, "rock": 2, "lith": "BIF"}]
    assert baselode.tool_ui.limits.merge_strip_log_points(points, 1)[0]["rock"] == pytest.approx(5.5 / 3.5)
    with pytest.raises(TypeError):
        baselode.tool_ui.limits.merge_strip_log_points(points, 1, categorical="rock")


def test_merging_never_spans_unsampled_gaps():
    points = [
        {"from": 0, "to": 1, "au": 1.0},
        {"from": 1, "to": 2, "au": 3.0},
        {"from": 100, "to": 101, "au": 5.0},
        {"au": 99.0},
    ]
    merged = baselode.tool_ui.limits.merge_strip_log_points(points, 2)
    assert merged == [{"from": 0, "to": 2, "au": 2.0}, {"from": 100, "to": 101, "au": 5.0}]
    with pytest.raises(ValueError, match="at least 2"):
        baselode.tool_ui.limits.merge_strip_log_points(points, 1)


def test_samples_never_bridge_gaps_or_make_intervals():
    points = [
        {"from": 0, "to": 1, "au": 1.0},
        {"depth": 100.0, "au": 9.0},
        {"from": 100, "to": 101, "au": 5.0},
        {"from": 50, "to": 50, "au": 3.0},
    ]
    merged = baselode.tool_ui.limits.merge_strip_log_points(points, 3)
    assert merged == [
        {"from": 0, "to": 1, "au": 1.0},
        {"depth": 75.0, "au": 6.0},
        {"from": 100, "to": 101, "au": 5.0},
    ]
    partial = [{"from": 0.0, "depth": 10.0, "au": 1.0}, {"to": 100.0, "depth": 11.0, "au": 3.0},
               {"depth": 12.0, "au": 5.0}]
    assert baselode.tool_ui.limits.merge_strip_log_points(partial, 1) == [
        {"depth": 11.0, "au": 3.0},
    ]


def test_samples_sort_by_their_depth_and_overlaps_count_once():
    points = [{"from": 0.0, "depth": 100.0, "au": 1.0}, {"depth": 1.0, "au": 2.0}, {"depth": 2.0, "au": 4.0}]
    merged = baselode.tool_ui.limits.merge_strip_log_points(points, 2)
    assert merged == [
        {"depth": 1.5, "au": 3.0},
        {"from": 0.0, "depth": 100.0, "au": 1.0},
    ]
    overlapping = [
        {"from": 0, "to": 4, "lith": "A"},
        {"from": 1, "to": 5, "lith": "A"},
        {"from": 5, "to": 11, "lith": "B"},
    ]
    assert baselode.tool_ui.limits.merge_strip_log_points(overlapping, 1)[0]["lith"] == "B"


def test_merging_places_and_reads_rows_as_the_renderer_does():
    aliases = [{"md": 1, "au": 1}, {"md": 2, "au": 3}]
    assert baselode.tool_ui.limits.merge_strip_log_points(aliases, 1) == [{"depth": 1.5, "au": 2.0}]
    named = [{"samp_from": 0, "samp_to": 1, "au": 1.0}, {"samp_from": 1, "samp_to": 3, "au": "4"}]
    assert baselode.tool_ui.limits.merge_strip_log_points(named, 1) == [{"from": 0, "to": 3, "au": 3.0}]
    reversed_rows = [{"from": 5, "to": 3, "au": 100.0}, {"depth": 1, "au": 2.0}, {"depth": 2, "au": 4.0}]
    assert baselode.tool_ui.limits.merge_strip_log_points(reversed_rows, 1) == [{"depth": 1.5, "au": 3.0}]
    labels = [{"from": 0, "to": 1, "lith": "BIF "}, {"from": 1, "to": 2, "lith": " BIF"},
              {"from": 2, "to": 3.5, "lith": "SHL"}]
    assert baselode.tool_ui.limits.merge_strip_log_points(labels, 1)[0]["lith"] == "BIF "


def test_js_number_rules():
    js_number = baselode.tool_ui.limits._js_number
    assert js_number(" 12 ") == 12 and js_number("") == 0 and js_number("0x1A") == 26
    assert js_number(True) == 1 and js_number("0b11") == 3 and js_number(".5") == 0.5
    assert np.isnan(js_number("1_000")) and np.isnan(js_number([5])) and np.isinf(js_number("-Infinity"))
    text = baselode.tool_ui.limits._js_number_text
    assert [text(v) for v in (1e21, 1e-7, 0.000001, 100.0, 0.1, 123.456, -2.5e-9)] == [
        "1e+21", "1e-7", "0.000001", "100", "0.1", "123.456", "-2.5e-9",
    ]


def test_rounding_noise_is_not_a_gap():
    points = [{"from": i * 0.1, "to": i * 0.1 + 0.1, "au": 1.0} for i in range(10)]
    merged = baselode.tool_ui.limits.merge_strip_log_points(points, 1)
    assert len(merged) == 1 and merged[0]["au"] == pytest.approx(1.0)


def test_merging_drops_rows_it_cannot_place():
    points = [{"from": 0, "to": 1, "au": 1.0}, {"au": 99.0}, {"from": 1, "au": 50.0}]
    assert baselode.tool_ui.limits.merge_strip_log_points(points, 2) == [{"from": 0, "to": 1, "au": 1.0}]


def test_merging_keeps_the_first_nested_value():
    points = [{"from": 0, "to": 1, "tags": ["a"]}, {"from": 1, "to": 2, "tags": {"b": 1}}]
    assert baselode.tool_ui.limits.merge_strip_log_points(points, 1) == [{"from": 0, "to": 2, "tags": ["a"]}]


def frame(rows=2500):
    rng = np.random.default_rng(1)
    return pd.DataFrame({
        "au": rng.lognormal(0, 1, rows),
        "cu": rng.lognormal(3, 1, rows),
        "fe": rng.uniform(10, 60, rows),
        "lith": rng.choice(["BIF", "SHL"], rows),
    })


@pytest.mark.parametrize(
    "build",
    [
        lambda data, **kw: baselode.tool_ui.builders.scatter_plot_payload(data, "au", "cu", color_by="lith", **kw),
        lambda data, **kw: baselode.tool_ui.builders.histogram_payload(data, "au", group_by="lith", **kw),
        lambda data, **kw: baselode.tool_ui.builders.box_plot_payload(data, "au", **kw),
        lambda data, **kw: baselode.tool_ui.builders.violin_plot_payload(data, "au", **kw),
        lambda data, **kw: baselode.tool_ui.builders.ternary_plot_payload(data, "au", "cu", "fe", **kw),
    ],
)
def test_chart_builders_sample_and_warn(build):
    data = frame()
    with pytest.warns(baselode.tool_ui.limits.ToolUiSizeWarning, match="max_rows=2000"):
        assert len(build(data)["rows"]) == 2500
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        sampled = build(data, max_rows=100, seed=2)
        assert len(sampled["rows"]) == 100
        assert len(build(data.head(2000))["rows"]) == 2000
    picked = baselode.tool_ui.limits.sample_indexes(2500, 100, seed=2)
    assert sampled["rows"][0]["au"] == pytest.approx(data["au"].iloc[picked[0]])


def test_strip_log_builder_merges_and_warns():
    rows = 1200
    data = pd.DataFrame({
        "hole_id": "H1",
        "from": np.arange(rows) * 0.5,
        "to": np.arange(rows) * 0.5 + 0.5,
        "cu": np.linspace(0, 100, rows),
        "lith": np.where(np.arange(rows) < 600, "BIF", "SHL"),
    })
    with pytest.warns(baselode.tool_ui.limits.ToolUiSizeWarning, match="max_points=1000"):
        assert len(baselode.tool_ui.builders.strip_log_payload(data)["hole"]["points"]) == rows
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        payload = baselode.tool_ui.builders.strip_log_payload(data, max_points=100)
    points = payload["hole"]["points"]
    assert len(points) == 100
    assert points[0]["from"] == 0 and points[-1]["to"] == rows * 0.5
    assert points[0]["lith"] == "BIF" and points[-1]["lith"] == "SHL"
    assert [track["property"] for track in payload["tracks"]] == ["cu", "lith"]


def test_strip_log_builder_merges_categorical_codes_as_categories():
    data = pd.DataFrame({
        "hole_id": "H1",
        "from": np.arange(1200, dtype=float),
        "to": np.arange(1200, dtype=float) + 1,
        "rock": np.where(np.arange(1200) % 2 == 0, 1, 2),
    })
    tracks = [{"property": "rock", "display_type": "categorical"}]
    points = baselode.tool_ui.builders.strip_log_payload(data, tracks=tracks, max_points=100)["hole"]["points"]
    assert {point["rock"] for point in points} <= {1, 2}


def test_raster_payload_defaults_to_the_recommended_cells():
    data = np.arange(600 * 400, dtype=float).reshape(1, 600, 400)
    raster = baselode.geophysics.raster.GeophysicsRaster(data)
    grid = raster.to_tool_ui_payload()["raster"]["data"][0]
    cells = len(grid) * len(grid[0])
    assert cells <= baselode.tool_ui.limits.size_limits()["geophysics-raster"]["cells"]
    assert cells > 20_000
