# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Check Tool UI payloads before sending them to a chat UI.

The widgets reject a payload that does not match their schema and show an
"invalid visualisation contract" message instead.  Checking in Python finds
those mistakes in the backend, with the field that is wrong.

Needs the ``toolui`` extra (``pip install baselode[toolui]``), which provides
``jsonschema``.
"""

import json
import math
import sys

import baselode.tool_ui.definitions
import baselode.tool_ui.versions

try:
    import jsonschema as _jsonschema   # provided by the `toolui` extra
except ImportError:
    _jsonschema = None


class ToolUiPayloadError(ValueError):
    """A Tool UI payload the widget would reject.

    Attributes
    ----------
    kind : str
        The widget kind checked.
    issues : list of dict
        ``{"path": str, "message": str}`` per problem.
    """

    def __init__(self, kind, issues):
        self.kind = kind
        self.issues = issues
        lines = [f"{issue['path'] or '(payload)'}: {issue['message']}" for issue in issues]
        super().__init__(f"invalid {kind} Tool UI payload:\n  " + "\n  ".join(lines))


def _require_jsonschema():
    if _jsonschema is None:
        raise ImportError(
            "Checking Tool UI payloads needs jsonschema. "
            "Install it with: pip install 'baselode[toolui]'"
        )


_VALIDATORS = {}


def _validator(kind):
    if kind not in _VALIDATORS:
        schema = baselode.tool_ui.definitions.tool_ui_json_schema(kind)
        _VALIDATORS[kind] = _jsonschema.Draft202012Validator(schema)
    return _VALIDATORS[kind]


def _path(parts):
    text = ""
    for part in parts:
        if isinstance(part, int):
            text += f"[{part}]"
        else:
            text += f".{part}" if text else str(part)
    return text


def _json_issues(value, parts, issues):
    if value is None or isinstance(value, (bool, str)):
        return
    if isinstance(value, int):
        if abs(value) > sys.float_info.max:
            issues.append({
                "path": _path(parts),
                "message": "integer is too large for a JSON number; the browser reads it as infinity",
            })
        return
    if isinstance(value, float):
        if not math.isfinite(value):
            issues.append({
                "path": _path(parts),
                "message": f"{value} is not valid JSON; use None for missing values",
            })
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str):
                issues.append({"path": _path(parts), "message": f"key {key!r} is not a string"})
                continue
            _json_issues(item, [*parts, key], issues)
        return
    if isinstance(value, (list, tuple)):
        for index, item in enumerate(value):
            _json_issues(item, [*parts, index], issues)
        return
    issues.append({
        "path": _path(parts),
        "message": f"{type(value).__name__} is not a JSON value; convert it to a plain "
                   "str, int, float, bool, list, dict or None",
    })


def _message(error):
    if error.context:
        error = _jsonschema.exceptions.best_match(error.context)
    if list(error.absolute_path) == ["version"] and error.validator == "maximum":
        version = baselode.tool_ui.versions.result_version()
        return error, (
            "This payload uses a newer payload format than this Baselode supports "
            f"(version {version}); update baselode to show it."
        )
    return error, error.message


def _raster_issues(payload, issues):
    raster = payload.get("raster")
    bands = raster.get("data") if isinstance(raster, dict) else None
    if isinstance(bands, list) and bands and all(isinstance(band, list) for band in bands):
        first = bands[0]
        width = len(first[0]) if first and isinstance(first[0], list) else None
        same = all(
            len(band) == len(first)
            and all(isinstance(row, list) and len(row) == width for row in band)
            for band in bands
        )
        if not same:
            issues.append({
                "path": "raster.data",
                "message": "Raster bands must share one rectangular row/column shape.",
            })
    stretch = payload.get("stretch")
    if isinstance(stretch, dict):
        mode = stretch.get("mode")
        low, high = stretch.get("low", 2), stretch.get("high", 98)
        if mode == "absolute":
            low, high = stretch.get("min"), stretch.get("max")
        numbers = all(
            isinstance(limit, (int, float)) and not isinstance(limit, bool) for limit in (low, high)
        )
        if mode in ("relative", "absolute") and numbers and not low < high:
            issues.append({
                "path": "stretch",
                "message": "Stretch limits must increase (low < high, min < max).",
            })


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _id_key(value):
    # JavaScript compares ids by value and type: 1 equals 1.0 but not "1".
    return ("number", float(value)) if _number(value) else ("other", value)


def _scene_issues(payload, issues):
    drillholes = payload.get("drillholes")
    options = drillholes.get("options") if isinstance(drillholes, dict) else None
    if isinstance(options, dict):
        variable = options.get("selectedAssayVariable")
        if isinstance(variable, str) and variable and options.get("assayIntervalsByHole") is None:
            issues.append({
                "path": "drillholes.options.assayIntervalsByHole",
                "message": "selectedAssayVariable needs assayIntervalsByHole.",
            })
    logs = payload.get("stripLogs")
    holes = drillholes.get("holes") if isinstance(drillholes, dict) else None
    hole_ids = {
        _id_key(hole.get("id")) for hole in (holes if isinstance(holes, list) else [])
        if isinstance(hole, dict) and (isinstance(hole.get("id"), str) or _number(hole.get("id")))
    }
    for index, log in enumerate(logs if isinstance(logs, list) else []):
        hole_id = log.get("holeId") if isinstance(log, dict) else None
        if (isinstance(hole_id, str) or _number(hole_id)) and _id_key(hole_id) not in hole_ids:
            # Strip logs find their hole by exact id, type included.
            issues.append({
                "path": f"stripLogs[{index}].holeId",
                "message": "holeId matches no drillhole id (ids must be equal, with the same type).",
            })
        depths = log.get("depths") if isinstance(log, dict) else None
        values = log.get("values") if isinstance(log, dict) else None
        if not (isinstance(depths, list) and isinstance(values, list)):
            continue
        if len(depths) != len(values):
            issues.append({
                "path": f"stripLogs[{index}].values",
                "message": "depths and values must have the same length.",
            })
        elif len(depths) >= 2 and sum(depth is not None and value is not None for depth, value in zip(depths, values)) < 2:
            # The scene drops pairs with a missing depth or value and needs two left.
            issues.append({
                "path": f"stripLogs[{index}].values",
                "message": "A strip log needs at least two depths with values.",
            })
    overlays = payload.get("rasterOverlays")
    for index, overlay in enumerate(overlays if isinstance(overlays, list) else []):
        bounds = overlay.get("bounds") if isinstance(overlay, dict) else None
        if not isinstance(bounds, dict):
            continue
        edges = [bounds.get(key) for key in ("minX", "minY", "maxX", "maxY")]
        if not all(_number(edge) for edge in edges):
            # Only { x, y, width, height } can match; the JSON Schema checks it.
            continue
        min_x, min_y, max_x, max_y = edges
        # The scene reads { x, y, width, height } whenever width or height is
        # given, or x without maxX, so check that form then.
        sized_form = "width" in bounds or "height" in bounds or ("x" in bounds and "maxX" not in bounds)
        if sized_form:
            sized = (
                all(_number(bounds.get(key)) and bounds.get(key) > 0 for key in ("width", "height"))
                and all(key not in bounds or _number(bounds[key]) for key in ("x", "y"))
            )
            if not sized:
                issues.append({
                    "path": f"rasterOverlays[{index}].bounds",
                    "message": "Raster bounds with width or height need a positive width and height "
                               "(and numeric x and y when given).",
                })
        elif not (max_x > min_x and max_y > min_y):
            issues.append({
                "path": f"rasterOverlays[{index}].bounds",
                "message": "Raster bounds must have maxX > minX and maxY > minY.",
            })


def _repeated_id_issues(items, field, what, issues):
    if not isinstance(items, list):
        return
    seen = set()
    for index, item in enumerate(items):
        item_id = item.get("id") if isinstance(item, dict) else None
        if not isinstance(item_id, str):
            continue
        if item_id in seen:
            issues.append({
                "path": f"{field}[{index}].id",
                "message": f"{what} id {item_id} is repeated; each {what.lower()} needs its own id.",
            })
        seen.add(item_id)


def _unclosed_ring_issues(payload, issues):
    """Polygon rings whose last position does not repeat the first."""
    data = payload.get("data")
    features = data.get("features") if isinstance(data, dict) else None
    if not isinstance(features, list):
        return
    for index, feature in enumerate(features):
        geometry = feature.get("geometry") if isinstance(feature, dict) else None
        if not isinstance(geometry, dict) or not isinstance(geometry.get("coordinates"), list):
            continue
        if geometry.get("type") == "Polygon":
            polygons = [([], geometry["coordinates"])]
        elif geometry.get("type") == "MultiPolygon":
            polygons = [([part], polygon) for part, polygon in enumerate(geometry["coordinates"])
                        if isinstance(polygon, list)]
        else:
            continue
        for prefix, rings in polygons:
            for ring_index, ring in enumerate(rings):
                if isinstance(ring, list) and len(ring) >= 4 and ring[0] != ring[-1]:
                    where = "".join(f"[{part}]" for part in [*prefix, ring_index])
                    issues.append({
                        "path": f"data.features[{index}].geometry.coordinates{where}",
                        "message": "A ring must close: its last position repeats the first.",
                    })


def validate_tool_ui_payload(kind, payload):
    """Return the problems the widget would reject a payload for.

    First checks that every value can be written as JSON (no NaN, NumPy or
    pandas values); if so, checks the JSON against the widget's JSON Schema
    and the rules the schema cannot express: raster band shapes and
    increasing stretch limits; for the 3D scene, colour intervals for the
    selected property, strip logs on a drillhole of the scene with two or
    more depths with values and one value per depth, and overlay bounds the scene can read;
    for the multi-hole strip log, hole ids used once each; for the map,
    polygon rings that close.

    Parameters
    ----------
    kind : str
        A widget kind from ``baselode.tool_ui.definitions.widget_kinds()``.
    payload : dict
        The tool result or tool call arguments.

    Returns
    -------
    list of dict
        ``{"path": str, "message": str}`` per problem, empty when the payload
        is valid.  ``path`` names the field, e.g. ``tracks[0].property``.

    Raises
    ------
    ValueError
        For an unknown kind.
    ImportError
        When the ``toolui`` extra is not installed.
    """
    baselode.tool_ui.definitions.tool_name(kind)
    _require_jsonschema()
    issues = []
    _json_issues(payload, [], issues)
    if issues:
        return issues
    # Check what the browser receives: tuples become lists, and so on.
    payload = json.loads(json.dumps(payload))
    # The widgets upgrade a saved payload from an older format before
    # drawing it, so check the upgraded payload.
    payload = baselode.tool_ui.versions.upgrade_tool_ui_payload(kind, payload)
    errors = sorted(_validator(kind).iter_errors(payload), key=lambda error: [str(part) for part in error.absolute_path])
    for error in errors:
        detail, message = _message(error)
        issues.append({"path": _path(detail.absolute_path), "message": message})
    if kind == "geophysics-raster" and isinstance(payload, dict):
        _raster_issues(payload, issues)
    if kind == "3d-scene" and isinstance(payload, dict):
        _scene_issues(payload, issues)
    if kind == "strip-log-grid" and isinstance(payload, dict):
        _repeated_id_issues(payload.get("holes"), "holes", "Hole", issues)
    if kind == "map" and isinstance(payload, dict):
        _unclosed_ring_issues(payload, issues)
    return issues


def check_tool_ui_payload(kind, payload):
    """Raise when the widget would reject a payload; return it otherwise.

    Parameters
    ----------
    kind : str
        A widget kind from ``baselode.tool_ui.definitions.widget_kinds()``.
    payload : dict
        The tool result or tool call arguments.

    Returns
    -------
    dict
        ``payload``, unchanged.

    Raises
    ------
    ToolUiPayloadError
        Listing every problem by field.
    ImportError
        When the ``toolui`` extra is not installed.
    """
    issues = validate_tool_ui_payload(kind, payload)
    if issues:
        raise ToolUiPayloadError(kind, issues)
    return payload
