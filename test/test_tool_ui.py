# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Python Tool UI support agrees with the JavaScript widgets.

The tool definitions file is generated from the JS zod schemas; builder
output and hand-written payloads are parsed by those zod schemas too, so a
payload Python accepts is one the widget draws.
"""

import json
import math

import geopandas
import numpy as np
import pandas as pd
import pyproj
import pytest
import shapely.geometry

import baselode.drill.data
import baselode.geophysics.raster
import baselode.tool_ui.builders
import baselode.tool_ui.definitions
import baselode.tool_ui.validation
import js_parity

definitions = baselode.tool_ui.definitions
validation = baselode.tool_ui.validation
builders = baselode.tool_ui.builders


def zod_results(cases, tmp_path):
    """Parse ``[(kind, payload)]`` with the widgets' zod schemas."""
    source = tmp_path / "cases.json"
    target = tmp_path / "results.json"
    source.write_text(json.dumps([{"kind": kind, "payload": payload} for kind, payload in cases]))
    js_parity.run_script("tool_ui_parity.mjs", "check", source, target)
    return json.loads(target.read_text())


def intervals():
    return pd.DataFrame({
        "hole_id": ["DH1", "DH1", "DH1", "DH2"],
        "from": [0, 2.5, 5, 0],
        "to": [2.5, 5, 9, 4],
        "cu_ppm": [120.0, np.nan, 340.5, 10.0],
        "au_ppm": ["0.12", "NA", "1.5", "0.2"],
        "lithology": ["BAS", "DOL", None, "BAS"],
        "easting": [1.0, 1.0, 1.0, 2.0],
        "count": pd.array([1, None, 3, 4], dtype="Int64"),
    })


def samples():
    return pd.DataFrame({
        "cu": [1.0, 2.5, np.nan, 4.0, 3.0],
        "fe": [10, 20, 30, 40, 50],
        "si": np.array([5.0, 6.0, 7.0, np.inf, 9.0]),
        "zone": ["A", "B", "A", None, "B"],
        "sampled": pd.to_datetime(["2024-01-01", "2024-01-02", None, "2024-01-04", "2024-01-05"]),
    })


def raster_payload():
    values = np.arange(12, dtype=float).reshape(3, 4)
    values[0, 0] = np.nan
    raster = baselode.geophysics.raster.GeophysicsRaster(values, transform=(10, 0, 500, 0, -10, 900), crs="EPSG:28350")
    return raster.to_tool_ui_payload(title="TMI", units="nT", result_id="r1")


def built_payloads():
    frame = intervals()
    table = samples()
    return [
        ("strip-log", builders.strip_log_payload(frame, hole_id="DH1", title="DH1", result_id="s1")),
        ("strip-log-grid", builders.strip_log_grid_payload(
            frame, tracks=["cu_ppm", "lithology"], hole_labels={"DH2": "DH2 (east)"},
            metadata={"DH1": {"project": "Demo"}}, default_depth_range=(0, 9), result_id="g1",
        )),
        ("strip-log", builders.strip_log_payload(
            frame[frame.hole_id == "DH1"],
            tracks=["cu_ppm", {"property": "au_ppm", "chart_type": "bar", "log_scale": True},
                    {"property": "lithology", "use_patterns": True}],
            property_meta={"cu_ppm": {"label": "Cu", "unit": "ppm"}},
            depth_range=(0, 6), template="baselode-dark", height=500, result_id="s2",
            metadata={"project": "P1", "rl": np.float64(310.5)},
        )),
        ("strip-log", builders.strip_log_payload(
            pd.DataFrame({"depth": [1.0, 2.0, 3.5], "code": ["fr", "jt", "vn"], "v": [1, 2, 3]}),
            hole_id="DH9", result_id="s3",
        )),
        ("strip-log", builders.strip_log_payload(
            pd.DataFrame({"from": [0, 1], "to": [1, 2], "cu": [1, 2], "zone": [1, 2]}),
            hole_id="DH8", tracks=[{"property": "cu", "color_by": "zone"}], result_id="s4",
        )),
        ("scatter-plot", builders.scatter_plot_payload(
            table, "cu", "fe", color_by="zone", colour_map={"A": "#ff0000"}, marker_size=6,
            log_x=True, result_id="p1")),
        ("histogram-plot", builders.histogram_payload(table, "cu", group_by="zone", bins=10, log=True, result_id="p2")),
        ("box-plot", builders.box_plot_payload(table, "fe", group_by="zone", show_outliers=True, result_id="p3")),
        ("violin-plot", builders.violin_plot_payload(table, "si", show_box=True, show_mean_line=False, result_id="p4")),
        ("ternary-plot", builders.ternary_plot_payload(table, "cu", "fe", "si", color_by="zone", result_id="p5")),
        ("geophysics-raster", raster_payload()),
        ("map", builders.map_payload(
            pd.DataFrame({"hole_id": ["A", "B"], "easting": [400000, 400100], "northing": [6500000, 6500050],
                          "crs": ["EPSG:28350", "EPSG:28350"], "depth": [np.int64(120), 80], "type": ["RC", "DD"]}),
            color_by="type", size_by="depth", basemap="none", result_id="m1",
        )),
        ("map", builders.map_payload(
            pd.concat([
                builders.point_features(pd.DataFrame({"hole_id": ["A"], "easting": [400000.0], "northing": [6500000.0]}),
                                        crs="EPSG:28350"),
                builders.trace_lines(pd.DataFrame({"hole_id": ["A", "A"], "easting": [400000, 400020],
                                                   "northing": [6500000, 6500010]}), crs="EPSG:28350"),
            ]),
            label_by="hole_id", result_id="m2",
        )),
    ]


VALID = [
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": "DH1", "points": [{"x": 0, "y": 0, "z": 0, "md": 0}]}]}}),
    ("3d-scene", {
        "id": "x",
        "drillholes": {
            "holes": [{"id": "DH1", "points": [{"x": 0, "y": 0, "z": 0, "md": 0, "au": 1.5},
                                               {"x": 0, "y": 0, "z": -20, "md": 20}]}],
            "options": {"selectedAssayVariable": "__HAS_ASSAY__", "assayIntervalsByHole": {"dh1": [{"from": 0, "to": 5}]}},
        },
        "stripLogs": [{"holeId": "DH1", "depths": [0, 10, 20], "values": [1, None, 3]}],
    }),
    ("3d-scene", {
        "id": "y",
        "drillholes": {"holes": [{"id": 7, "points": [{"x": 0, "y": 0, "z": 0}, {"x": 0, "y": 0, "z": -5}]}]},
        "stripLogs": [{"holeId": 7.0, "depths": [0, 5], "values": [1, 2]}],
        "structuralDiscs": {"structures": [{"hole_id": "DH1", "depth": 5, "dip": None, "azimuth": None, "alpha": 30}]},
        "blocks": {"data": [{"x": 0, "y": 0, "z": 0, "dx": 5, "au": None}], "selectedProperty": "au",
                   "stats": {"type": "numeric", "min": None, "max": None}},
        "rasterOverlays": [
            {"source": {"type": "url", "url": "tmi.png"}, "bounds": {"minX": 0, "minY": 0, "maxX": 10, "maxY": 5}},
            {"source": {"type": "url", "url": "tmi.png"}, "bounds": {"minX": 5, "minY": 0, "maxX": 1, "maxY": 5,
                                                                    "width": 4, "height": 5}},
        ],
        "camera": {"viewState": {"camera": {"x": 1, "y": 1, "z": 1}, "target": {"x": 0, "y": 0, "z": 0}}},
    }),
    ("strip-log", {"id": "x", "hole": {"id": "DH1", "points": [{"from": 0, "to": 1, "cu": 2}]},
                   "tracks": [{"property": "cu"}], "depthRange": [0, 10]}),
    ("geophysics-raster", {"id": "x", "raster": {"data": [[[1, None], [3, 4]]]},
                           "stretch": {"mode": "absolute", "min": 0, "max": 5}}),
    ("map", {"id": "x", "data": {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": "A", "geometry": {"type": "Point", "coordinates": [117.5, -31.2]},
         "properties": {"au": None}},
        {"type": "Feature", "id": "A", "geometry": {"type": "LineString", "coordinates": [[117.5, -31.2], [117.6, -31.3]]}},
    ]}}),
]

INVALID = [
    ("map", {"id": "x", "data": {"type": "FeatureCollection", "features": []}}, "data.features"),
    ("map", {"id": "x", "data": {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": [[
            [[117, -31], [117.1, -31], [117.1, -31.1], [117, -31.1]]]]}}]}},
     "data.features[0].geometry.coordinates[0][0]"),
    ("map", {"id": "x", "data": {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [1, 2]}}]}, "basemap": "streets"}, "basemap"),
    ("strip-log-grid", {"id": "x", "holes": [], "tracks": [{"property": "cu"}]}, "holes"),
    ("strip-log-grid", {"id": "x", "holes": [{"id": "A", "points": []}, {"id": "A", "points": []}],
                        "tracks": [{"property": "cu"}]}, "holes[1].id"),
    ("strip-log", {"id": "x", "hole": {"id": "DH1", "points": []}, "tracks": []}, "tracks"),
    ("strip-log", {"id": "x", "hole": {"id": "DH1", "points": []},
                   "tracks": [{"property": "cu", "chartType": "pie"}]}, "tracks[0].chartType"),
    ("strip-log", {"id": "x", "hole": {"id": "DH1", "points": []},
                   "tracks": [{"property": "cu"}], "depthRange": [0, 1, 2]}, "depthRange"),
    ("scatter-plot", {"id": "x", "rows": [], "xProp": "a"}, ""),
    ("scatter-plot", {"id": "x", "rows": [], "xProp": "a", "yProp": "b", "markerOpacity": 2}, "markerOpacity"),
    ("histogram-plot", {"id": "", "rows": [], "prop": "a"}, "id"),
    ("3d-scene", {"id": "x", "background": "grey"}, "background"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": "DH1", "points": [{"x": "0", "y": 0, "z": 0}]}]}},
     "drillholes.holes[0].points[0].x"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"points": [{"x": 0, "y": 0, "z": 0}]}]}}, "drillholes.holes[0]"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": "DH1", "points": [{"x": 0, "y": 0, "z": 0}]}], "options": {"selectedAssayVariable": "au"}}},
     "drillholes.options.assayIntervalsByHole"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": "DH1", "points": [{"x": 0, "y": 0, "z": 0}]}]},
                  "stripLogs": [{"holeId": "DH1", "depths": [0, 1, 2], "values": [1, 2]}]}, "stripLogs[0].values"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": "DH1", "points": [{"x": 0, "y": 0, "z": 0}]}]},
                  "stripLogs": [{"holeId": "DH1", "depths": [0, 10], "values": [1, None]}]},
     "stripLogs[0].values"),
    ("3d-scene", {"id": "x", "stripLogs": [{"holeId": "DH1", "depths": [0, 10], "values": [1, 2]}]},
     "stripLogs[0].holeId"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": [], "points": [{"x": 0, "y": 0, "z": 0}]}]}},
     "drillholes.holes[0].id"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": 7, "points": [{"x": 0, "y": 0, "z": 0}]}]},
                  "stripLogs": [{"holeId": "7", "depths": [0, 10], "values": [1, 2]}]},
     "stripLogs[0].holeId"),
    ("3d-scene", {"id": "x", "rasterOverlays": [{"source": {"type": "url", "url": "u"},
                                                "bounds": {"minX": 0, "minY": 0, "maxX": 9, "maxY": 9, "width": 0}}]},
     "rasterOverlays[0].bounds"),
    ("3d-scene", {"id": "x", "rasterOverlays": [{"source": {"type": "url", "url": "u"},
                                                "bounds": {"minX": 0, "minY": 0, "maxX": 9, "maxY": 9, "height": 4}}]},
     "rasterOverlays[0].bounds"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": "DH1", "points": [{"x": 0, "y": 0, "z": 0}]}],
                                          "options": {"palette": ["#fff", "red"]}}},
     "drillholes.options.palette[1]"),
    ("3d-scene", {"id": "x", "drillholes": {"holes": [{"id": "DH1", "points": [{"x": 0, "y": 0, "z": 0}]}],
                                          "options": {"bins": 10**9}}},
     "drillholes.options.bins"),
    ("3d-scene", {"id": "x", "structuralDiscs": {"structures": [{"hole_id": "DH1", "depth": 1, "dip": "45"}]}},
     "structuralDiscs.structures[0].dip"),
    ("3d-scene", {"id": "x", "blocks": {"data": [{"x": 0, "y": 0, "z": 0, "dx": 0}], "selectedProperty": "au"}},
     "blocks.data[0].dx"),
    ("3d-scene", {"id": "x", "rasterOverlays": [{"source": {"type": "url", "url": "u"},
                                                "bounds": {"minX": 5, "minY": 0, "maxX": 1, "maxY": 1}}]},
     "rasterOverlays[0].bounds"),
    ("3d-scene", {"id": "x", "camera": {"viewState": {"camera": {"x": 1, "y": 1}, "target": {"x": 0, "y": 0, "z": 0}}}},
     "camera.viewState.camera"),
    ("geophysics-raster", {"id": "x", "raster": {"data": [[[1, 2], [3]]]}}, "raster.data"),
    ("geophysics-raster", {"id": "x", "raster": {"data": [[[1]]]},
                           "stretch": {"mode": "relative", "low": 90, "high": 10}}, "stretch"),
    ("geophysics-raster", {"id": "x", "raster": {"data": [[[1]]]}, "palette": "rainbowish"}, "palette"),
]


def test_widget_kinds_and_names():
    assert definitions.widget_kinds() == [
        "strip-log", "strip-log-grid", "3d-scene", "geophysics-raster", "scatter-plot",
        "histogram-plot", "box-plot", "violin-plot", "ternary-plot", "map",
    ]
    assert definitions.tool_name("strip-log") == "baselode_strip_log"
    assert definitions.kind_for_tool_name("baselode_box_plot") == "box-plot"
    assert definitions.kind_for_tool_name("logs", {"strip-log": "logs"}) == "strip-log"
    assert definitions.kind_for_tool_name("baselode_strip_log", {"strip-log": "logs"}) is None
    with pytest.raises(ValueError, match="unknown Tool UI kind"):
        definitions.tool_name("pie-chart")


def test_tool_definitions_defaults_and_options():
    every = definitions.tool_definitions()
    assert [d["kind"] for d in every] == definitions.widget_kinds()
    for definition in every:
        assert set(definition) == {"kind", "name", "description", "inputSchema"}
        assert definition["description"]
        assert definition["inputSchema"]["type"] == "object"
    chosen = definitions.tool_definitions(
        tool_names={"strip-log": "show_log"}, kinds=["strip-log", "box-plot", "strip-log"],
        descriptions={"box-plot": "Boxes."},
    )
    assert [(d["kind"], d["name"], d["description"]) for d in chosen][1] == ("box-plot", "baselode_box_plot", "Boxes.")
    assert chosen[0]["name"] == "show_log" and len(chosen) == 2


def test_tool_definitions_are_fresh_copies():
    first = definitions.tool_definitions(kinds=["strip-log"])[0]
    first["inputSchema"]["properties"].clear()
    assert definitions.tool_definitions(kinds=["strip-log"])[0]["inputSchema"]["properties"]
    schema = definitions.tool_ui_json_schema("box-plot")
    schema["required"].append("nothing")
    assert "nothing" not in definitions.tool_ui_json_schema("box-plot")["required"]


@pytest.mark.parametrize("options, message", [
    ({"kinds": ["pie"]}, "unknown Tool UI kind"),
    ({"kinds": "strip-log"}, "list of widget kinds"),
    ({"descriptions": {"pie": "x"}}, "unknown Tool UI kind"),
    ({"descriptions": {"box-plot": " "}}, "non-empty"),
    ({"tool_names": {"pie": "x"}}, "unknown Tool UI kind"),
    ({"tool_names": {"strip-log": ""}}, "non-empty"),
    ({"tool_names": {"strip-log": "baselode_box_plot"}}, "unique"),
    ({"tool_names": ["strip-log"]}, "dict"),
])
def test_tool_definitions_reject_bad_options(options, message):
    with pytest.raises(ValueError, match=message):
        definitions.tool_definitions(**options)


def test_python_and_zod_agree_on_valid_and_invalid_payloads(tmp_path):
    cases = [*VALID, *[(kind, payload) for kind, payload, _ in INVALID]]
    results = zod_results(cases, tmp_path)
    for (kind, payload), result in zip(VALID, results[:len(VALID)]):
        assert result["success"], (kind, result["issues"])
        assert validation.validate_tool_ui_payload(kind, payload) == []
    for (kind, payload, path), result in zip(INVALID, results[len(VALID):]):
        assert not result["success"], (kind, payload)
        issues = validation.validate_tool_ui_payload(kind, payload)
        assert issues, (kind, payload)
        assert path in [issue["path"] for issue in issues], (kind, issues)


def test_builder_payloads_pass_python_and_zod(tmp_path):
    cases = built_payloads()
    results = zod_results(cases, tmp_path)
    for (kind, payload), result in zip(cases, results):
        assert result["success"], (kind, result["issues"])
        assert validation.validate_tool_ui_payload(kind, payload) == [], kind
        json.dumps(payload, allow_nan=False)
        if kind == "strip-log":
            # Python's mirror of the widget's column types agrees with the widget.
            assert baselode.tool_ui.limits.strip_log_column_types(payload["hole"]["points"]) == result["columnTypes"]
            for track in payload["tracks"]:
                assert result["columnTypes"][track["property"]] in ("numeric", "categorical")
                if "colorBy" in track:
                    assert result["columnTypes"][track["colorBy"]] == "categorical"


def test_check_raises_with_every_issue():
    with pytest.raises(validation.ToolUiPayloadError) as caught:
        validation.check_tool_ui_payload("scatter-plot", {"id": "", "rows": [], "xProp": "a", "yProp": "b"})
    assert caught.value.kind == "scatter-plot"
    assert caught.value.issues[0]["path"] == "id"
    assert "id:" in str(caught.value)
    payload = {"id": "x", "rows": [], "xProp": "a", "yProp": "b"}
    assert validation.check_tool_ui_payload("scatter-plot", payload) is payload


def test_validation_reports_values_json_cannot_hold():
    payload = {"id": "x", "rows": [{"a": float("nan"), "b": np.int64(3), "c": pd.Timestamp("2024-01-01")}],
               "xProp": "a", "yProp": "b"}
    issues = validation.validate_tool_ui_payload("scatter-plot", payload)
    assert [issue["path"] for issue in issues] == ["rows[0].a", "rows[0].b", "rows[0].c"]
    assert "None" in issues[0]["message"]


def test_validation_reports_integers_json_numbers_cannot_hold():
    payload = {"id": "x", "drillholes": {"holes": [{"id": 10**400, "points": [{"x": 0, "y": 0, "z": 0}]}]}}
    issues = validation.validate_tool_ui_payload("3d-scene", payload)
    assert [issue["path"] for issue in issues] == ["drillholes.holes[0].id"]


def test_validation_reads_tuples_as_json_arrays():
    payload = {"id": "x", "hole": {"id": "DH1", "points": ()}, "tracks": ({"property": "cu"},), "depthRange": (0, 5)}
    assert validation.validate_tool_ui_payload("strip-log", payload) == []


def test_validation_needs_the_toolui_extra(monkeypatch):
    monkeypatch.setattr(validation, "_jsonschema", None)
    with pytest.raises(ImportError, match=r"baselode\[toolui\]"):
        validation.validate_tool_ui_payload("box-plot", {})


def test_strip_log_builder_picks_the_hole_and_columns():
    payload = builders.strip_log_payload(intervals(), hole_id="DH1", result_id="s1")
    assert payload["hole"]["id"] == "DH1"
    assert [track["property"] for track in payload["tracks"]] == ["cu_ppm", "au_ppm", "lithology", "count"]
    assert {track["property"]: track["displayType"] for track in payload["tracks"]}["lithology"] == "categorical"
    points = payload["hole"]["points"]
    assert len(points) == 3
    assert set(points[0]) == {"from", "to", "cu_ppm", "au_ppm", "lithology", "count"}
    assert points[1]["cu_ppm"] is None and points[1]["au_ppm"] is None and points[1]["count"] is None
    assert points[0]["au_ppm"] == 0.12 and points[2]["lithology"] is None
    assert isinstance(points[0]["count"], int)


def test_strip_log_builder_errors():
    frame = intervals()
    with pytest.raises(ValueError, match="2 holes"):
        builders.strip_log_payload(frame)
    with pytest.raises(ValueError, match="no rows"):
        builders.strip_log_payload(frame, hole_id="DH7")
    with pytest.raises(ValueError, match="copy them"):
        builders.strip_log_payload(frame, hole_id="DH1", tracks=["easting"])
    with pytest.raises(ValueError, match="not in the DataFrame"):
        builders.strip_log_payload(frame, hole_id="DH1", tracks=["zn_ppm"])
    with pytest.raises(ValueError, match="depth column"):
        builders.strip_log_payload(frame.drop(columns=["from"]), hole_id="DH1")
    with pytest.raises(ValueError, match="hole_id"):
        builders.strip_log_payload(frame.drop(columns=["hole_id"]))
    with pytest.raises(ValueError, match="unknown track option"):
        builders.strip_log_payload(frame, hole_id="DH1", tracks=[{"property": "cu_ppm", "colour": "red"}])
    with pytest.raises(ValueError, match="chart type"):
        builders.strip_log_payload(frame, hole_id="DH1", tracks=[{"property": "cu_ppm", "chart_type": "pie"}])


def test_strip_log_builder_uses_point_logs_for_depth_only_categories():
    frame = pd.DataFrame({"depth": [1.0, 2.0], "code": ["fr", "jt"]})
    payload = builders.strip_log_payload(frame, hole_id="DH9", result_id="s3")
    assert payload["tracks"] == [{"property": "code", "displayType": "categorical", "chartType": "point-log"}]


def test_strip_log_builder_writes_colour_codes_as_text():
    # The widget colours only by text columns; numeric codes would be ignored.
    frame = pd.DataFrame({"from": [0, 1, 2], "to": [1, 2, 3], "cu": [1, 2, 3], "zone": [1, 2, np.nan]})
    payload = builders.strip_log_payload(frame, hole_id="DH1", tracks=[{"property": "cu", "color_by": "zone"}])
    assert [point["zone"] for point in payload["hole"]["points"]] == ["1", "2", None]


def test_strip_log_builder_keeps_the_track_property_among_its_options():
    frame = pd.DataFrame({"from": [0, 1], "to": [1, 2], "cu": [1.0, 2.0], "au": [0.1, 0.2]})
    payload = builders.strip_log_payload(frame, hole_id="DH1", tracks=[{"property": "cu", "property_options": ["au"]}])
    assert payload["tracks"][0]["propertyOptions"] == ["cu", "au"]


def test_strip_log_builder_keeps_codes_for_categorical_chart_types():
    frame = pd.DataFrame({"from": [0, 1, 2], "to": [1, 2, 3], "code": ["01", "BAS", "02"]})
    payload = builders.strip_log_payload(frame, hole_id="DH1", tracks=[{"property": "code", "chart_type": "categorical"}])
    assert payload["tracks"][0]["displayType"] == "categorical"
    assert [point["code"] for point in payload["hole"]["points"]] == ["01", "BAS", "02"]


def test_strip_log_builder_keeps_depth_beside_from_and_to():
    frame = pd.DataFrame({"from": [0, None], "to": [1, None], "depth": [0.5, 4.0], "cu": [1.0, 2.0]})
    payload = builders.strip_log_payload(frame, hole_id="DH1")
    assert payload["hole"]["points"][1] == {"from": None, "to": None, "depth": 4.0, "cu": 2.0}


def test_strip_log_builder_draws_dip_as_a_numeric_track():
    frame = pd.DataFrame({"depth": [1.0, 2.0], "dip": ["45", "60"]})
    payload = builders.strip_log_payload(frame, hole_id="DH1")
    assert payload["tracks"] == [{"property": "dip", "displayType": "numeric"}]
    assert [point["dip"] for point in payload["hole"]["points"]] == [45, 60]


def test_strip_log_builder_uses_point_logs_when_no_row_has_an_interval():
    frame = pd.DataFrame({"from": [None, None], "to": [None, None], "depth": [1.0, 2.0], "code": ["fr", "jt"]})
    payload = builders.strip_log_payload(frame, hole_id="DH1")
    assert payload["tracks"][0]["chartType"] == "point-log"
    frame.loc[0, ["from", "to"]] = [0.5, 1.5]
    assert "chartType" not in builders.strip_log_payload(frame, hole_id="DH1")["tracks"][0]


def test_strip_log_builder_chooses_point_logs_per_track():
    # Assays span intervals; structural codes sit at a depth on other rows.
    frame = pd.DataFrame({
        "from": [0.0, 2.0, None], "to": [2.0, 4.0, None], "depth": [None, None, 3.1],
        "lith": ["BAS", "DOL", None], "code": [None, None, "fr"],
    })
    tracks = {track["property"]: track for track in builders.strip_log_payload(frame, hole_id="DH1")["tracks"]}
    assert "chartType" not in tracks["lith"]
    assert tracks["code"]["chartType"] == "point-log"
    zero = pd.DataFrame({"from": [1.0, 2.0], "to": [1.0, 2.0], "code": ["fr", "jt"]})
    assert builders.strip_log_payload(zero, hole_id="DH1")["tracks"][0]["chartType"] == "point-log"


@pytest.mark.parametrize("flags", [[True, False], pd.array([True, None], dtype="boolean"), [True, None]])
def test_strip_log_builder_reads_true_false_columns_as_categories(flags, tmp_path):
    frame = pd.DataFrame({"depth": [1.0, 2.0], "veined": flags})
    payload = builders.strip_log_payload(frame, hole_id="DH1")
    assert payload["tracks"] == [{"property": "veined", "displayType": "categorical", "chartType": "point-log"}]
    result = zod_results([("strip-log", payload)], tmp_path)[0]
    assert result["success"] and result["columnTypes"]["veined"] == "categorical"


def test_strip_log_builder_rejects_a_numeric_track_also_used_for_colour():
    frame = pd.DataFrame({"from": [0, 1], "to": [1, 2], "cu": [1.0, 2.0], "zone": [1, 2]})
    with pytest.raises(ValueError, match="both as numbers and as categories"):
        builders.strip_log_payload(frame, hole_id="DH1", tracks=["zone", {"property": "cu", "color_by": "zone"}])


def test_strip_log_builder_rejects_one_column_as_numbers_and_categories():
    frame = pd.DataFrame({"from": [0, 1], "to": [1, 2], "code": ["1", "2"]})
    with pytest.raises(ValueError, match="both as numbers and as categories"):
        builders.strip_log_payload(frame, hole_id="DH1", tracks=[
            {"property": "code", "chart_type": "bar"},
            {"property": "code", "display_type": "categorical"},
        ])


def test_strip_log_builder_ignores_null_words_when_choosing_point_logs():
    frame = pd.DataFrame({"from": [0.0, None], "to": [2.0, None], "depth": [None, 3.0], "code": ["null", "fr"]})
    assert builders.strip_log_payload(frame, hole_id="DH1")["tracks"][0]["chartType"] == "point-log"


def test_builders_reject_repeated_column_names():
    frame = pd.DataFrame([[1.0, 2.0, "A", "B"]], columns=["x", "y", "unit", "unit"])
    with pytest.raises(ValueError, match="more than one column named unit"):
        builders.scatter_plot_payload(frame, "x", "y", color_by="unit")
    assert builders.scatter_plot_payload(frame, "x", "y")["rows"] == [{"x": 1.0, "y": 2.0}]
    log = pd.DataFrame([[0, 1, 5.0, "a", "b"]], columns=["from", "to", "cu", "note", "note"])
    assert [t["property"] for t in builders.strip_log_payload(log, hole_id="DH1")["tracks"]] == ["cu"]
    with pytest.raises(ValueError, match="more than one column named note"):
        builders.strip_log_payload(log, hole_id="DH1", tracks=["cu", "note"])


def test_strip_log_builder_sends_what_older_line_names_mean():
    frame = pd.DataFrame({"from": [0, 1], "to": [1, 2], "cu": [1.0, 2.0]})
    tracks = builders.strip_log_payload(frame, hole_id="DH1", tracks=[
        {"property": "cu", "chart_type": "step-line"}, {"property": "cu", "chart_type": "filled-line"},
    ])["tracks"]
    assert [(t["chartType"], t.get("stepped"), t.get("fillArea")) for t in tracks] == [("line", True, None), ("line", None, True)]
    with pytest.raises(ValueError, match="color_by"):
        builders.strip_log_payload(frame, hole_id="DH1", tracks=[{"property": "cu", "chart_type": "colored-line"}])


def test_strip_log_builder_ignores_rows_with_no_hole_id_for_a_named_hole():
    frame = pd.DataFrame({"hole_id": ["DH1", None], "from": [0, 1], "to": [1, 2], "cu": [1.0, 2.0]})
    for name in ("nan", "None"):
        with pytest.raises(ValueError, match="no rows"):
            builders.strip_log_payload(frame, hole_id=name)


def test_builders_turn_numpy_options_into_plain_values():
    payload = builders.strip_log_payload(
        pd.DataFrame({"from": [0], "to": [1], "cu": [1.0]}), hole_id="DH1", height=np.int64(420),
        tracks=[{"property": "cu", "log_scale": np.bool_(True)}], show_legend=np.bool_(False),
    )
    json.dumps(payload, allow_nan=False)
    assert payload["height"] == 420 and payload["tracks"][0]["logScale"] is True
    chart = builders.histogram_payload(samples(), "cu", height=np.float64(300), bins=np.int32(5))
    json.dumps(chart, allow_nan=False)
    assert validation.validate_tool_ui_payload("histogram-plot", chart) == []


def test_strip_log_builder_leaves_out_rows_without_a_hole():
    frame = pd.DataFrame({"hole_id": ["DH1", None, "DH1"], "from": [0, 1, 2], "to": [1, 2, 3], "cu": [1, 99, 3]})
    payload = builders.strip_log_payload(frame)
    assert payload["hole"]["id"] == "DH1"
    assert [point["cu"] for point in payload["hole"]["points"]] == [1, 3]


@pytest.mark.parametrize("tracks, message", [
    (["cu", "au"], "'au' has no values"),
    (["cu", "comments"], "comment column"),
    ([{"property": "cu", "color_by": "au"}], "'au' has no values"),
    ([{"property": "cu", "chart_type": "multi-line", "multi_props": ["cu", "lith"]}], "categorical values"),
    ([{"property": "cu", "property_options": ["cu", "au"]}], "'au' has no values"),
])
def test_strip_log_builder_rejects_columns_the_widget_would_swap(tracks, message):
    frame = pd.DataFrame({"from": [0, 1], "to": [1, 2], "cu": [1.0, 2.0], "au": [np.nan, np.nan],
                          "comments": ["vein", "fault"], "lith": ["BAS", "DOL"]})
    with pytest.raises(ValueError, match=message):
        builders.strip_log_payload(frame, hole_id="DH1", tracks=tracks)


def test_chart_builders_keep_only_drawn_columns():
    payload = builders.scatter_plot_payload(samples(), "cu", "si", result_id="p1")
    assert set(payload["rows"][0]) == {"cu", "si"}
    assert payload["rows"][3]["si"] is None
    assert payload["id"] == "p1" and "colorBy" not in payload
    assert builders.histogram_payload(samples(), "cu")["id"]
    with pytest.raises(ValueError, match="not in the DataFrame"):
        builders.box_plot_payload(samples(), "zn")
    with pytest.raises(ValueError, match="unknown template"):
        builders.box_plot_payload(samples(), "cu", template="dark")
    with pytest.raises(TypeError):
        builders.box_plot_payload(samples().to_dict("records"), "cu")


def test_json_value_converts_numpy_and_pandas():
    assert builders.json_value(np.float32(1.5)) == 1.5
    assert builders.json_value(np.int16(4)) == 4
    assert builders.json_value(np.bool_(True)) is True
    assert builders.json_value(pd.NA) is None
    assert builders.json_value(pd.NaT) is None
    assert builders.json_value(np.datetime64("NaT", "ns")) is None
    assert builders.json_value(float("-inf")) is None
    assert builders.json_value(pd.Timestamp("2024-01-02")) == "2024-01-02T00:00:00"
    assert builders.json_value({1: np.array([1, np.nan])}) == {"1": [1.0, None]}


def test_strip_log_payload_has_no_subtitle():
    payload = builders.strip_log_payload(intervals(), hole_id="DH1", title="DH1", result_id="s1")
    assert "subtitle" not in payload
    assert "subtitle" not in baselode.tool_ui.definitions.tool_ui_json_schema("strip-log")["properties"]
    with pytest.raises(TypeError):
        builders.strip_log_payload(intervals(), hole_id="DH1", subtitle="9 intervals")
    # Options after the title are keyword-only, so a call written for the old
    # signature (subtitle fifth) fails rather than shifting its values.
    with pytest.raises(TypeError):
        builders.strip_log_payload(intervals(), "DH1", None, "DH1", None, {"cu_ppm": {"unit": "ppm"}})


def test_strip_log_grid_builder_draws_each_hole_with_shared_tracks():
    payload = builders.strip_log_grid_payload(intervals(), hole_ids=["DH2", "DH1"], result_id="g1")
    assert [hole["id"] for hole in payload["holes"]] == ["DH2", "DH1"]
    assert [len(hole["points"]) for hole in payload["holes"]] == [1, 3]
    assert [track["property"] for track in payload["tracks"]] == ["cu_ppm", "au_ppm", "lithology", "count"]
    assert payload["holes"][0]["points"][0]["au_ppm"] == 0.2


def test_strip_log_grid_builder_shares_max_points_between_holes():
    frame = pd.DataFrame({
        "hole_id": ["A"] * 6 + ["B"] * 2,
        "from": [0, 1, 2, 3, 4, 5, 0, 1],
        "to": [1, 2, 3, 4, 5, 6, 1, 2],
        "cu": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0],
    })
    payload = builders.strip_log_grid_payload(frame, max_points=4)
    assert [len(hole["points"]) for hole in payload["holes"]] == [2, 2]



def test_strip_log_grid_builder_errors():
    frame = intervals()
    with pytest.raises(ValueError, match="hole_id column"):
        builders.strip_log_grid_payload(frame.drop(columns=["hole_id"]))
    with pytest.raises(ValueError, match="no rows for hole 'DH7'"):
        builders.strip_log_grid_payload(frame, hole_ids=["DH1", "DH7"])
    with pytest.raises(ValueError, match="more than once"):
        builders.strip_log_grid_payload(frame, hole_ids=["DH1", "DH1"])
    with pytest.raises(ValueError, match="must not be empty"):
        builders.strip_log_grid_payload(frame, hole_ids=["DH1", ""])
    blank = frame.assign(hole_id=["DH1", "DH1", "DH1", " "])
    assert [hole["id"] for hole in builders.strip_log_grid_payload(blank)["holes"]] == ["DH1"]
    with pytest.raises(ValueError, match="copy them"):
        builders.strip_log_grid_payload(frame, tracks=["easting"])
    with pytest.raises(ValueError, match="less than the 2 holes"):
        builders.strip_log_grid_payload(frame, max_points=1)
    with pytest.raises(ValueError, match="at least 1"):
        builders.strip_log_grid_payload(frame, max_points=0)


def test_strip_log_grid_builder_warns_about_too_many_holes(monkeypatch):
    limits = baselode.tool_ui.limits.size_limits()
    limits["strip-log-grid"] = {**limits["strip-log-grid"], "holes": 1}
    monkeypatch.setattr(baselode.tool_ui.limits, "size_limits", lambda: limits)
    with pytest.warns(baselode.tool_ui.limits.ToolUiSizeWarning, match="hole_ids with at most 1 holes"):
        builders.strip_log_grid_payload(intervals())


def collar_frame():
    return pd.DataFrame({"hole_id": ["A", "B"], "easting": [400000.0, 400100.0],
                         "northing": [6500000.0, 6500100.0], "crs": "EPSG:28350"})


def test_map_builder_reads_eastings_with_their_crs():
    collars = pd.DataFrame({
        "hole_id": [1, 2, 3], "easting": [400000.0, None, 400100.0], "northing": [6500000.0, 6500010.0, 6500050.0],
        "crs": "EPSG:28350", "au": [0.5, 2.0, None],
    })
    with pytest.warns(UserWarning, match="1 rows without usable coordinates"):
        payload = builders.map_payload(collars, color_by="au", properties=["easting"])
    assert payload["crs"] == "EPSG:28350"
    assert payload["data"]["features"] == [
        {"type": "Feature", "id": "1", "geometry": {"type": "Point", "coordinates": [400000.0, 6500000.0]},
         "properties": {"au": 0.5, "easting": 400000.0}},
        {"type": "Feature", "id": "3", "geometry": {"type": "Point", "coordinates": [400100.0, 6500050.0]},
         "properties": {"au": None, "easting": 400100.0}},
    ]


def test_map_builder_converts_other_systems_with_pyproj():
    longitude, latitude = pyproj.Transformer.from_crs(27700, 4326, always_xy=True).transform(530000.0, 180000.0)
    frame = pd.DataFrame({"hole_id": ["A"], "x": [530000.0], "y": [180000.0]})
    payload = builders.map_payload(frame, "x", "y", crs=27700, properties=["x"])
    assert "crs" not in payload
    feature = payload["data"]["features"][0]
    assert feature["geometry"]["coordinates"] == [pytest.approx(longitude), pytest.approx(latitude)]
    # The source column still goes, under its own name.
    assert feature["properties"] == {"x": 530000.0}
    # GeoJSON given as is is converted the same way; a position that fails leaves its feature out.
    geojson = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [530000.0, 180000.0]}},
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [99999999.0, 99999999.0]}},
    ]}
    with pytest.warns(UserWarning, match="1 features without usable coordinates"):
        converted = builders.map_payload(geojson, crs="EPSG:27700")
    assert converted["data"]["features"][0]["geometry"]["coordinates"] == [pytest.approx(longitude),
                                                                          pytest.approx(latitude)]
    assert len(converted["data"]["features"]) == 1


def test_map_builder_chooses_coordinates_it_can_place():
    # Eastings use the frame's crs, given as a float code by a column with gaps.
    local = pd.DataFrame({"hole_id": ["A", "B"], "easting": [400000.0, None], "northing": [6500000.0, None],
                          "crs": [28350, None]})
    with pytest.warns(UserWarning):
        assert builders.map_payload(local)["crs"] == "EPSG:28350"
    # A partial coordinate join: longitude and latitude place more points.
    partial = pd.DataFrame({"hole_id": ["A", "B", "C"], "easting": [400000.0, None, None],
                            "northing": [6500000.0, None, None], "crs": "EPSG:28350",
                            "longitude": [117.0, 117.1, 117.2], "latitude": [-31.0, -31.1, -31.2]})
    assert len(builders.map_payload(partial)["data"]["features"]) == 3
    # No eastings matched (a failed coordinate join): longitude and latitude are used.
    unmatched = pd.DataFrame({"hole_id": ["A"], "easting": [None], "northing": [None],
                              "longitude": [121.5], "latitude": [-30.7]})
    assert builders.map_payload(unmatched)["data"]["features"][0]["geometry"]["coordinates"] == [121.5, -30.7]


def test_map_builder_draws_geodataframes_of_any_geometry():
    tenement = shapely.geometry.Polygon([(400000, 6500000), (400200, 6500000), (400200, 6500200)])
    frame = geopandas.GeoDataFrame(
        {"name": ["E 01/1", "road"], "area": ["1.2", "n/a"]},
        geometry=[tenement, shapely.geometry.LineString([(400000, 6500000), (400100, 6500100)])],
        crs="EPSG:28350",
    )
    payload = builders.map_payload(frame, id_column="name", size_by="area", color="#b4c49c")
    assert payload["crs"] == "EPSG:28350"
    assert payload["color"] == "#b4c49c"
    polygon, line = payload["data"]["features"]
    assert (polygon["id"], polygon["geometry"]["type"], polygon["properties"]) == ("E 01/1", "Polygon", {"area": 1.2})
    assert (line["geometry"]["type"], line["properties"]) == ("LineString", {"area": None})


def test_trace_lines_combine_with_collar_points():
    collars = builders.point_features(collar_frame())
    traces = pd.DataFrame({"hole_id": [1, 1, None, 2, " ", " ", 3, 3], "easting": [400000, 400010, 400020, 400100, 1, 2,
                                                                                   400200, 400200],
                           "northing": [6500000, 6500010, 6500020, 6500100, 1, 2, 6500200, 6500200]})
    # A hole id index beside the column is fine.
    lines = builders.trace_lines(traces.set_index("hole_id", drop=False), crs="EPSG:28350")
    # Numeric ids read as text; a hole with one position in plan (such as a
    # vertical hole), or a blank id, has no line.
    assert list(lines["hole_id"]) == ["1"]
    assert list(lines.geometry.iloc[0].coords) == [(400000.0, 6500000.0), (400010.0, 6500010.0)]
    payload = builders.map_payload(pd.concat([collars, lines]))
    assert [(f["id"], f["geometry"]["type"]) for f in payload["data"]["features"]] == [
        ("A", "Point"), ("B", "Point"), ("1", "LineString")]


@pytest.mark.parametrize("change, options, message", [
    ({"crs": None}, {}, "need their crs"),
    ({"easting": [np.inf, None]}, {}, "no row has coordinates"),
    ({}, {"color_by": "au"}, "not in the DataFrame: au"),
    ({}, {"basemap": "streets"}, "unknown basemap"),
])
def test_map_builder_errors(change, options, message):
    with pytest.raises(ValueError, match=message):
        builders.map_payload(collar_frame().assign(**change), **options)


def test_map_builder_asks_for_the_crs_of_eastings_in_geojson():
    geojson = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [400000.0, 6500000.0]}}]
    with pytest.raises(ValueError, match="need their crs"):
        builders.map_payload(geojson)
    with pytest.raises(TypeError, match="GeoJSON"):
        builders.map_payload("not geojson")


def test_map_builder_thins_only_lines_keeping_their_ends():
    line = {"type": "Feature", "geometry": {"type": "LineString",
                                            "coordinates": [[117 + i / 1000, -31.0] for i in range(10)]}}
    point = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [117.0, -31.0]}}
    ring = [[117.0, -31.0], [117.1, -31.0], [117.1, -31.1], [117.05, -31.15], [117.0, -31.1], [117.0, -31.0]]
    polygon = {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}}
    payload = builders.map_payload([line, point, polygon], max_vertices=10)
    thinned, kept, shape = payload["data"]["features"]
    assert thinned["geometry"]["coordinates"] == [[117.0, -31.0], [117.004, -31.0], [117.009, -31.0]]
    assert kept["geometry"] == point["geometry"]
    assert shape["geometry"]["coordinates"] == [ring]
    with pytest.raises(ValueError, match="allow at least 9"):
        builders.map_payload([line, point, polygon], max_vertices=8)


def test_map_builder_keeps_closed_lines_drawable_when_thinning():
    loop = [[117 + 0.1 * math.cos(i * math.pi / 5), -31 + 0.1 * math.sin(i * math.pi / 5)] for i in range(10)]
    closed = [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": loop + loop[:1]}}]
    path = builders.map_payload(closed, max_vertices=4)["data"]["features"][0]["geometry"]["coordinates"]
    assert len(path) == 4 and path[0] == path[-1]
    assert len({tuple(position) for position in path}) == 3
    with pytest.raises(ValueError, match="allow at least 4"):
        builders.map_payload(closed, max_vertices=3)


def test_map_builder_draws_rings_of_any_length_and_skips_empty_parts():
    frame = geopandas.GeoDataFrame(
        {"name": ["triangle", "square", "parts", "points", "nothing"]},
        geometry=[
            shapely.geometry.LinearRing([(117, -31), (117.1, -31), (117.1, -31.1)]),
            shapely.geometry.LinearRing([(117, -31), (117.1, -31), (117.1, -31.1), (117, -31.1)]),
            shapely.from_wkt("MULTILINESTRING (EMPTY, (117 -31, 118 -31))"),
            shapely.from_wkt("MULTIPOINT (EMPTY, (117 -31))"),
            shapely.from_wkt("MULTILINESTRING (EMPTY)"),
        ],
        crs="EPSG:4326",
    )
    with pytest.warns(UserWarning, match="1 features without usable coordinates"):
        features = builders.map_payload(frame, id_column="name")["data"]["features"]
    assert [(f["id"], f["geometry"]["type"], len(f["geometry"]["coordinates"])) for f in features] == [
        ("triangle", "LineString", 4), ("square", "LineString", 5),
        ("parts", "MultiLineString", 1), ("points", "MultiPoint", 1)]


def test_map_builder_sends_large_whole_number_ids_as_text():
    features = [{"type": "Feature", "id": 9007199254740992 + i,
                 "geometry": {"type": "Point", "coordinates": [117, -31]}} for i in range(2)]
    features.append({"type": "Feature", "id": 42, "geometry": {"type": "Point", "coordinates": [117, -31]}})
    ids = [feature["id"] for feature in builders.map_payload(features)["data"]["features"]]
    assert ids == ["9007199254740992", "9007199254740993", 42]
    # A nullable integer column with a gap keeps them apart too.
    frame = pd.DataFrame({"hole_id": pd.array([9007199254740992, 9007199254740993, pd.NA], dtype="Int64"),
                          "longitude": [117.0, 117.1, 117.2], "latitude": [-31.0, -31.0, -31.0]})
    ids = [feature.get("id") for feature in builders.map_payload(frame)["data"]["features"]]
    assert ids == ["9007199254740992", "9007199254740993", None]


def test_point_features_choose_placeable_columns_and_refuse_a_geometry_column_of_values():
    frame = pd.DataFrame({"hole_id": ["A"], "easting": [400100.0], "northing": [10.0],
                          "crs": ["EPSG:28350"], "longitude": [117.0], "latitude": [-31.0]})
    # The eastings land past the widget's latitude limit, so longitude and latitude are used.
    points = builders.point_features(frame)
    assert (points.geometry.iloc[0].x, points.geometry.iloc[0].y) == (117.0, -31.0)
    with pytest.raises(ValueError, match="rename it"):
        builders.point_features(frame.assign(geometry=["vertical"]))


def test_loaded_collars_combine_with_their_traces():
    # load_collars makes a longitude and latitude geometry column; the points
    # replace it, in the system of the eastings the traces share.
    collars = baselode.drill.data.load_collars(pd.DataFrame({
        "hole_id": ["A"], "longitude": [117.0], "latitude": [-31.0],
        "easting": [400000.0], "northing": [6500000.0], "crs": ["EPSG:28350"]}))
    traces = pd.DataFrame({"hole_id": ["A", "A"], "easting": [400000.0, 400020.0],
                           "northing": [6500000.0, 6499980.0]})
    holes = pd.concat([builders.point_features(collars, crs="EPSG:28350"),
                       builders.trace_lines(traces, crs="EPSG:28350")])
    payload = builders.map_payload(holes)
    assert payload["crs"] == "EPSG:28350"
    assert [(feature["id"], feature["geometry"]["type"]) for feature in payload["data"]["features"]] == [
        ("A", "Point"), ("A", "LineString")]
    assert payload["data"]["features"][0]["geometry"]["coordinates"] == [400000.0, 6500000.0]


def test_map_builder_makes_points_from_the_columns_named_on_a_geodataframe():
    # load_collars places these by longitude and latitude, one of which is missing.
    collars = baselode.drill.data.load_collars(pd.DataFrame({
        "hole_id": ["A", "B"], "longitude": [117.0, None], "latitude": [-31.0, None],
        "easting": [400000.0, 400100.0], "northing": [6500000.0, 6500100.0]}))
    payload = builders.map_payload(collars, x="easting", y="northing", crs="EPSG:28350")
    assert payload["crs"] == "EPSG:28350"
    assert [feature["geometry"]["coordinates"] for feature in payload["data"]["features"]] == [
        [400000.0, 6500000.0], [400100.0, 6500100.0]]


def test_map_builder_leaves_out_geometries_that_collapse_in_plan_before_sampling():
    frame = geopandas.GeoDataFrame(
        {"name": ["vertical", "sliver", "collar"]},
        geometry=[shapely.from_wkt("LINESTRING Z (117 -31 0, 117 -31 -100)"),
                  shapely.from_wkt("POLYGON ((117 -31, 117.1 -31, 117 -31, 117.1 -31, 117 -31))"),
                  shapely.geometry.Point(117.2, -31)],
        crs="EPSG:4326",
    )
    with pytest.warns(UserWarning, match="2 features without usable coordinates"):
        payload = builders.map_payload(frame, id_column="name", max_features=1)
    assert [feature["id"] for feature in payload["data"]["features"]] == ["collar"]


def test_map_builder_thins_an_out_and_back_closed_line_to_distinct_positions():
    a, b, c, d = [117.0, -31.0], [117.1, -31.0], [117.1, -31.1], [117.0, -31.1]
    star = [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": [a, b, a, c, a, d, a]}}]
    path = builders.map_payload(star, max_vertices=4)["data"]["features"][0]["geometry"]["coordinates"]
    assert len(path) == 4 and path[0] == path[-1] == a
    assert len({tuple(position) for position in path}) == 3


def test_map_builder_thins_a_loop_to_positions_spread_around_it():
    loop = [[117 + 0.01 * math.cos(2 * math.pi * i / 100), -31 + 0.01 * math.sin(2 * math.pi * i / 100)]
            for i in range(100)]
    feature = {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [*loop, loop[0]]}}
    path = builders.map_payload([feature], max_vertices=4)["data"]["features"][0]["geometry"]["coordinates"]
    assert [loop.index(position) for position in path] == [0, 33, 67, 0]


def test_map_builder_drops_repeated_positions_so_closed_lines_keep_their_shape():
    a, b, c = [117.0, -31.0], [117.1, -31.0], [117.1, -31.1]
    closed = [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": [a, a, a, b, c, a, a, a]}}]
    path = builders.map_payload(closed, max_vertices=4)["data"]["features"][0]["geometry"]["coordinates"]
    assert path == [a, b, c, a]


def test_map_builder_drops_empty_holes_and_never_sends_an_empty_map():
    holed = geopandas.GeoDataFrame(
        geometry=[shapely.from_wkt("POLYGON ((117 -31, 117.1 -31, 117.1 -31.1, 117 -31), EMPTY)")], crs="EPSG:4326")
    rings = builders.map_payload(holed)["data"]["features"][0]["geometry"]["coordinates"]
    assert len(rings) == 1
    # A polygon whose only ring is one position repeated has nothing to draw.
    degenerate = geopandas.GeoDataFrame(
        geometry=[shapely.from_wkt("LINESTRING (117 -31, 117 -31)")], crs="EPSG:4326")
    with pytest.raises(ValueError, match="nothing has a position"), pytest.warns(UserWarning):
        builders.map_payload(degenerate)


def test_map_builder_sends_large_whole_number_values_as_text():
    frame = pd.DataFrame({"collar": [9007199254740992, 9007199254740993], "longitude": [117.0, 117.1],
                          "latitude": [-31.0, -31.0], "depth": [12, 30]})
    features = builders.map_payload(frame, label_by="collar", properties=["depth"])["data"]["features"]
    assert [feature["properties"]["collar"] for feature in features] == ["9007199254740992", "9007199254740993"]
    assert [feature["properties"]["depth"] for feature in features] == [12, 30]


def test_map_builder_samples_only_features_it_can_draw(monkeypatch):
    usable = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [117 + i / 100, -31.0]}}
              for i in range(5)]
    missing = [{"type": "Feature", "geometry": None}] * 5
    with pytest.warns(UserWarning, match="5 features without usable coordinates"):
        payload = builders.map_payload(missing + usable, max_features=5)
    assert len(payload["data"]["features"]) == 5
    limits = baselode.tool_ui.limits.size_limits()
    limits["map"] = {**limits["map"], "features": 1}
    monkeypatch.setattr(baselode.tool_ui.limits, "size_limits", lambda: limits)
    with pytest.warns(baselode.tool_ui.limits.ToolUiSizeWarning, match="max_features=1"):
        builders.map_payload(collar_frame())


def test_map_builder_takes_a_geodataframe_crs_from_its_crs_column():
    frame = geopandas.GeoDataFrame(
        {"hole_id": ["A"], "crs": ["EPSG:28350"]},
        geometry=[shapely.geometry.Point(400000.0, 6500000.0)],
    )
    assert frame.crs is None
    assert builders.map_payload(frame)["crs"] == "EPSG:28350"


def test_map_builder_sends_plan_positions_only():
    longitude, latitude = pyproj.Transformer.from_crs(27700, 4326, always_xy=True).transform(530000.0, 180000.0)
    frame = geopandas.GeoDataFrame(
        {"name": ["flat", "deep"]},
        geometry=[shapely.geometry.Point(530000.0, 180000.0, float("nan")),
                  shapely.geometry.Point(530000.0, 180000.0, -250.0)],
        crs="EPSG:27700",
    )
    # A missing elevation does not lose the position when it is converted.
    for feature in builders.map_payload(frame)["data"]["features"]:
        assert feature["geometry"]["coordinates"] == [pytest.approx(longitude), pytest.approx(latitude)]
    measured = [{"type": "Feature", "geometry": {"type": "LineString",
                                                 "coordinates": [[117, -31, 5, 9], [117.1, -31, None], [117.2, -31]]}}]
    assert builders.map_payload(measured, max_vertices=2)["data"]["features"][0]["geometry"]["coordinates"] == [
        [117.0, -31.0], [117.2, -31.0]]


def test_map_builder_leaves_out_what_the_widget_cannot_place_before_sampling():
    features = [
        {"type": "Feature", "id": "pole", "geometry": {"type": "Point", "coordinates": [117.0, 86.0]}},
        {"type": "Feature", "id": "kept", "geometry": {"type": "Point", "coordinates": [117.0, -31.0]}},
    ]
    with pytest.warns(UserWarning, match="1 features without usable coordinates"):
        payload = builders.map_payload(features, crs=4326, max_features=1)
    assert [feature["id"] for feature in payload["data"]["features"]] == ["kept"]
    # In a system the widget converts itself, positions are checked where they land but sent as given.
    projected = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [400000.0, 6500000.0]}},
                 {"type": "Feature", "geometry": {"type": "Point", "coordinates": [400000.0, 10.0]}}]
    with pytest.warns(UserWarning, match="1 features without usable coordinates"):
        sent = builders.map_payload(projected, crs="EPSG:28350")
    assert sent["data"]["features"][0]["geometry"]["coordinates"] == [400000.0, 6500000.0]


def test_map_builder_closes_rings_and_keeps_only_usable_ids():
    features = [
        {"type": "Feature", "id": np.nan, "geometry": {"type": "Polygon", "coordinates": [
            [[117, -31], [117.1, -31], [117.1, -31.1], [117, -31.1]]]}},
        {"type": "Feature", "id": np.int64(7), "geometry": {"type": "Point", "coordinates": [117, -31]}},
        {"type": "Feature", "id": pd.NA, "geometry": {"type": "Point", "coordinates": [117, -31]}},
    ]
    polygon, numbered, unnamed = builders.map_payload(features)["data"]["features"]
    assert polygon["geometry"]["coordinates"][0][-1] == [117.0, -31.0]
    assert "id" not in polygon and "id" not in unnamed
    assert numbered["id"] == 7


def test_map_builder_leaves_out_missing_and_empty_geojson_geometries():
    features = [
        {"type": "Feature", "id": "kept", "geometry": {"type": "Point", "coordinates": [117.0, -31.0]}},
        {"type": "Feature", "geometry": None},
        {"type": "Feature", "geometry": {"type": "LineString", "coordinates": []}},
        {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[117, -31], [117.1, -31], [117, -31]]]}},
    ]
    with pytest.warns(UserWarning, match="3 features without usable coordinates"):
        payload = builders.map_payload(features)
    assert [feature["id"] for feature in payload["data"]["features"]] == ["kept"]
    with pytest.raises(ValueError, match="nothing has a position"), pytest.warns(UserWarning):
        builders.map_payload(features[1:])


def test_map_builder_leaves_out_property_values_the_widget_cannot_show(tmp_path):
    features = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [117.0, -31.0]},
                 "properties": {"au": np.float64(1.5), "extra": {"source": "GSWA"}, "tags": ["a"], "ok": True}}]
    with pytest.warns(UserWarning, match="left out: extra, tags"):
        payload = builders.map_payload(features)
    assert payload["data"]["features"][0]["properties"] == {"au": 1.5, "ok": True}
    assert zod_results([("map", payload)], tmp_path)[0]["success"]


def test_map_builder_draws_rings_and_refuses_collections():
    ring = geopandas.GeoDataFrame(geometry=[shapely.geometry.LinearRing([(117, -31), (117.1, -31), (117.1, -31.1)])],
                                  crs="EPSG:4326")
    assert builders.map_payload(ring)["data"]["features"][0]["geometry"]["type"] == "LineString"
    collection = geopandas.GeoDataFrame(
        geometry=[shapely.geometry.GeometryCollection([shapely.geometry.Point(117, -31)])], crs="EPSG:4326")
    with pytest.raises(ValueError, match="not GeometryCollection; explode"):
        builders.map_payload(collection)

