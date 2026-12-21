# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Build chat Tool UI payloads from pandas DataFrames.

Each builder returns a JSON-safe dict for one widget: send it as the result
of the matching ``baselode_*`` tool (see ``baselode.tool_ui.definitions``).
Rows carry only the columns the widget draws, missing values become
``None`` and NumPy and pandas values become plain Python ones.

The geophysics raster payload comes from
``baselode.geophysics.raster.GeophysicsRaster.to_tool_ui_payload``.
"""

import datetime
import math
import uuid
import warnings

import geopandas
import numpy as np
import pandas as pd
import pyproj
import shapely.geometry

import baselode.datamodel
import baselode.drill.columns
import baselode.tool_ui.limits

TEMPLATES = ("baselode", "baselode-dark", "plotly-default")
STRIP_LOG_CHART_TYPES = (
    "bar", "markers", "line", "markers+line", "categorical",
    "colored-line", "multi-line", "multi-stacked",
    "filled-line", "step-line", "heat-strip",
    "two-curve", "composition", "point-log",
)


def json_value(value):
    """Return a value as plain JSON: ``None`` for missing, Python numbers.

    Parameters
    ----------
    value : object
        A cell value.

    Returns
    -------
    None, bool, int, float, str, list or dict
        NaN, NaT, ``pd.NA`` and infinite numbers become ``None``; NumPy
        scalars become Python ones; dates become ISO 8601 text; anything
        else that is not JSON becomes its ``str``.
    """
    if value is None or value is pd.NA or value is pd.NaT:
        return None
    if isinstance(value, (bool, np.bool_)):
        return bool(value)
    if isinstance(value, (int, np.integer)):
        return int(value)
    if isinstance(value, (float, np.floating)):
        value = float(value)
        return value if math.isfinite(value) else None
    if isinstance(value, str):
        return value
    if isinstance(value, (pd.Timestamp, datetime.datetime, datetime.date, np.datetime64)):
        stamp = pd.Timestamp(value)
        return None if pd.isna(stamp) else stamp.isoformat()
    if isinstance(value, dict):
        return {str(key): json_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, np.ndarray)):
        return [json_value(item) for item in value]
    return str(value)


def _records(frame, columns, numeric=()):
    """Return the given columns as JSON-safe row dicts.

    Parameters
    ----------
    frame : pandas.DataFrame
    columns : list of str
        Columns to keep, in order, without repeats.
    numeric : iterable of str
        Columns converted to numbers first; text that is not a number
        becomes ``None``.

    Returns
    -------
    list of dict
    """
    columns = list(dict.fromkeys(columns))
    data = frame.loc[:, columns].copy()
    for column in numeric:
        data[column] = pd.to_numeric(data[column], errors="coerce")
    # astype(object) keeps ints as ints when a column also holds missing values.
    values = data.astype(object).to_numpy()
    return [
        {column: json_value(row[index]) for index, column in enumerate(columns)}
        for row in values
    ]


def _require_frame(frame):
    if not isinstance(frame, pd.DataFrame):
        raise TypeError("expected a pandas DataFrame")


def _require_columns(frame, columns, role="column"):
    missing = [column for column in columns if column not in frame.columns]
    if missing:
        raise ValueError(f"{role} not in the DataFrame: {', '.join(map(str, missing))}")
    repeated = sorted({str(column) for column in columns if (frame.columns == column).sum() > 1})
    if repeated:
        raise ValueError(f"the DataFrame has more than one column named {', '.join(repeated)}")


def _base(result_id, title, template, height, show_mode_bar):
    if template is not None and template not in TEMPLATES:
        raise ValueError(f"unknown template {template!r}; expected one of {list(TEMPLATES)}")
    payload = {"id": str(result_id) if result_id else str(uuid.uuid4())}
    if title is not None:
        payload["title"] = str(title)
    if template is not None:
        payload["template"] = template
    if height is not None:
        payload["height"] = height
    if show_mode_bar is not None:
        payload["showModeBar"] = bool(show_mode_bar)
    return payload


def _set(payload, key, value, convert=None):
    if value is not None:
        payload[key] = convert(value) if convert else value


def _colour_map(value):
    if isinstance(value, str):
        return value
    return {str(key): str(colour) for key, colour in dict(value).items()}


def _limit(kind, part, count, given, what, option):
    """Warn when a payload is over its recommended size and no limit was given."""
    recommended = baselode.tool_ui.limits.size_limits()[kind][part]
    if given is None and count > recommended:
        warnings.warn(
            f"{count} {what} is more than the {recommended} recommended for a {kind} "
            f"payload; pass {option}={recommended} to thin it",
            baselode.tool_ui.limits.ToolUiSizeWarning,
            stacklevel=3,
        )


def _analytics(frame, kind, result_id, title, template, height, show_mode_bar,
               numeric, categorical, max_rows, seed):
    _require_frame(frame)
    _require_columns(frame, [*numeric, *categorical])
    payload = _base(result_id, title, template, height, show_mode_bar)
    _limit(kind, "rows", len(frame), max_rows, "rows", "max_rows")
    if max_rows is not None:
        # Sample first, so a large table is never turned into JSON whole.
        frame = baselode.tool_ui.limits.sample_rows(frame, max_rows, seed)
    payload["rows"] = _records(frame, [*numeric, *categorical], numeric=numeric)
    return payload


def scatter_plot_payload(frame, x, y, color_by=None, colour_map=None, marker_color=None,
                         marker_size=None, marker_opacity=None, log_x=False, log_y=False,
                         title=None, template=None, height=None, show_mode_bar=None,
                         result_id=None, max_rows=None, seed=0):
    """Return a ``baselode_scatter_plot`` payload: two numeric columns.

    Parameters
    ----------
    frame : pandas.DataFrame
        One row per sample.
    x, y : str
        Numeric columns for the axes.  Text that is not a number is dropped
        as missing.
    color_by : str, optional
        Categorical column to colour points by (up to about 10 values).
    colour_map : str or dict, optional
        ``commodity``, ``lithology`` or a dict of category to CSS colour.
    marker_color : str, optional
        Single CSS colour when not colouring by a column.
    marker_size, marker_opacity : float, optional
        Point size in pixels and opacity from 0 to 1.
    log_x, log_y : bool, optional
        Log-scale an axis.
    title, template, height, show_mode_bar, result_id : optional
        Heading, chart style (``baselode``, ``baselode-dark`` or
        ``plotly-default``), height in pixels, Plotly toolbar, and a stable
        id (a random UUID by default).
    max_rows : int, optional
        Keep a seeded random sample of at most this many rows (see
        ``baselode.tool_ui.limits.sample_rows``).  Without it, more rows
        than the recommended size (2,000) give a ``ToolUiSizeWarning``.
    seed : int, optional
        Seed for that sample (default 0).

    Returns
    -------
    dict
    """
    categorical = [color_by] if color_by else []
    payload = _analytics(frame, "scatter-plot", result_id, title, template, height,
                         show_mode_bar, [x, y], categorical, max_rows, seed)
    payload.update({"xProp": x, "yProp": y})
    _set(payload, "colorBy", color_by)
    _set(payload, "colourMap", colour_map, _colour_map)
    _set(payload, "markerColor", marker_color, str)
    _set(payload, "markerSize", marker_size, float)
    _set(payload, "markerOpacity", marker_opacity, float)
    if log_x or log_y:
        payload["log"] = {"x": bool(log_x), "y": bool(log_y)}
    return json_value(payload)


def _distribution(frame, kind, column, group_by, colour_map, marker_color, log, title,
                  template, height, show_mode_bar, result_id, max_rows, seed):
    categorical = [group_by] if group_by else []
    payload = _analytics(frame, kind, result_id, title, template, height, show_mode_bar,
                         [column], categorical, max_rows, seed)
    payload["prop"] = column
    _set(payload, "groupBy", group_by)
    _set(payload, "colourMap", colour_map, _colour_map)
    _set(payload, "markerColor", marker_color, str)
    if log:
        payload["log"] = True
    return payload


def histogram_payload(frame, column, group_by=None, bins=None, opacity=None, colour_map=None,
                      marker_color=None, log=False, title=None, template=None, height=None,
                      show_mode_bar=None, result_id=None, max_rows=None, seed=0):
    """Return a ``baselode_histogram_plot`` payload for one numeric column.

    Parameters
    ----------
    frame : pandas.DataFrame
    column : str
        Numeric column to bin.
    group_by : str, optional
        Categorical column; one overlaid histogram per value.
    bins : int, optional
        Number of bins.
    opacity : float, optional
        Bar opacity from 0 to 1.
    colour_map, marker_color : optional
        As for ``scatter_plot_payload``.
    log : bool, optional
        Log-scale the count axis.
    title, template, height, show_mode_bar, result_id, max_rows, seed : optional
        As for ``scatter_plot_payload``.

    Returns
    -------
    dict
    """
    payload = _distribution(frame, "histogram-plot", column, group_by, colour_map, marker_color,
                            log, title, template, height, show_mode_bar, result_id,
                            max_rows, seed)
    _set(payload, "bins", bins, int)
    _set(payload, "opacity", opacity, float)
    return json_value(payload)


def box_plot_payload(frame, column, group_by=None, show_outliers=None, colour_map=None,
                     marker_color=None, log=False, title=None, template=None, height=None,
                     show_mode_bar=None, result_id=None, max_rows=None, seed=0):
    """Return a ``baselode_box_plot`` payload for one numeric column.

    Parameters
    ----------
    frame : pandas.DataFrame
    column : str
        Numeric column to plot.
    group_by : str, optional
        Categorical column; one box per value.
    show_outliers : bool, optional
        Draw outlier points.
    colour_map, marker_color, log : optional
        As for ``histogram_payload``; ``log`` scales the value axis.
    title, template, height, show_mode_bar, result_id, max_rows, seed : optional
        As for ``scatter_plot_payload``.

    Returns
    -------
    dict
    """
    payload = _distribution(frame, "box-plot", column, group_by, colour_map, marker_color,
                            log, title, template, height, show_mode_bar, result_id,
                            max_rows, seed)
    _set(payload, "showOutliers", show_outliers, bool)
    return json_value(payload)


def violin_plot_payload(frame, column, group_by=None, show_box=None, show_mean_line=None,
                        colour_map=None, marker_color=None, log=False, title=None,
                        template=None, height=None, show_mode_bar=None, result_id=None,
                        max_rows=None, seed=0):
    """Return a ``baselode_violin_plot`` payload for one numeric column.

    Parameters
    ----------
    frame : pandas.DataFrame
    column : str
        Numeric column to plot.
    group_by : str, optional
        Categorical column; one violin per value.
    show_box, show_mean_line : bool, optional
        Draw a box inside each violin, and the mean line.
    colour_map, marker_color, log : optional
        As for ``box_plot_payload``.
    title, template, height, show_mode_bar, result_id, max_rows, seed : optional
        As for ``scatter_plot_payload``.

    Returns
    -------
    dict
    """
    payload = _distribution(frame, "violin-plot", column, group_by, colour_map, marker_color,
                            log, title, template, height, show_mode_bar, result_id,
                            max_rows, seed)
    _set(payload, "showBox", show_box, bool)
    _set(payload, "showMeanLine", show_mean_line, bool)
    return json_value(payload)


def ternary_plot_payload(frame, a, b, c, color_by=None, colour_map=None, marker_color=None,
                         marker_size=None, marker_opacity=None, title=None, template=None,
                         height=None, show_mode_bar=None, result_id=None, max_rows=None,
                         seed=0):
    """Return a ``baselode_ternary_plot`` payload: three columns as proportions.

    Parameters
    ----------
    frame : pandas.DataFrame
    a, b, c : str
        Numeric columns for the three corners.
    color_by, colour_map, marker_color, marker_size, marker_opacity : optional
        As for ``scatter_plot_payload``.
    title, template, height, show_mode_bar, result_id, max_rows, seed : optional
        As for ``scatter_plot_payload``.

    Returns
    -------
    dict
    """
    categorical = [color_by] if color_by else []
    payload = _analytics(frame, "ternary-plot", result_id, title, template, height,
                         show_mode_bar, [a, b, c], categorical, max_rows, seed)
    payload.update({"aProp": a, "bProp": b, "cProp": c})
    _set(payload, "colorBy", color_by)
    _set(payload, "colourMap", colour_map, _colour_map)
    _set(payload, "markerColor", marker_color, str)
    _set(payload, "markerSize", marker_size, float)
    _set(payload, "markerOpacity", marker_opacity, float)
    return json_value(payload)


_LINE_ALIASES = {"step-line": "stepped", "filled-line": "fillArea", "colored-line": None}

_TRACK_KEYS = {
    "id": "id", "property": "property", "label": "label", "display_type": "displayType",
    "chart_type": "chartType", "colour_map": "colourMap", "color_by": "colorBy",
    "log_scale": "logScale", "use_patterns": "usePatterns", "stepped": "stepped",
    "fill_area": "fillArea", "start_from_zero": "startFromZero", "multi_props": "multiProps",
    "property_options": "propertyOptions",
    "allow_property_selection": "allowPropertySelection",
    "allow_chart_type_selection": "allowChartTypeSelection", "show_legend": "showLegend",
}


def _track(spec, display_types):
    if isinstance(spec, str):
        spec = {"property": spec}
    if not isinstance(spec, dict):
        raise TypeError("each track must be a column name or a dict")
    track = {}
    for key, value in spec.items():
        name = _TRACK_KEYS.get(key, key)
        if name not in _TRACK_KEYS.values():
            raise ValueError(f"unknown track option {key!r}")
        if value is not None:
            track[name] = value
    if "property" not in track:
        raise ValueError("each track needs a property")
    if "displayType" not in track:
        if track.get("chartType") in ("categorical", "point-log"):
            track["displayType"] = "categorical"
        else:
            track["displayType"] = display_types.get(track["property"], "numeric")
    if "propertyOptions" in track:
        # The widget starts a track on its first option when the property is
        # not among them, which would draw a different measurement.
        options = [str(option) for option in track["propertyOptions"]]
        track["propertyOptions"] = list(dict.fromkeys([track["property"], *options]))
    if "colourMap" in track:
        track["colourMap"] = _colour_map(track["colourMap"])
    chart_type = track.get("chartType")
    if chart_type is not None and chart_type not in STRIP_LOG_CHART_TYPES:
        raise ValueError(f"unknown chart type {chart_type!r}")
    # The widget draws these older names as a plain line; send what they mean.
    if chart_type in _LINE_ALIASES:
        if _LINE_ALIASES[chart_type] is None:
            raise ValueError("colored-line is not drawn by the chat strip log; use line with color_by")
        track["chartType"] = "line"
        track[_LINE_ALIASES[chart_type]] = True
    return track


def _holds_booleans(values):
    """Return whether a column holds only True/False (and missing) values."""
    if pd.api.types.is_bool_dtype(values):
        return True
    if values.dtype != object:
        return False
    present = values.dropna()
    return len(present) > 0 and all(isinstance(value, (bool, np.bool_)) for value in present)


def _category_present(values):
    """Return which values the widget draws as a category (not blank, nan, null or none)."""
    text = values.astype(str).str.strip()
    return values.notna() & (text != "") & ~text.str.lower().isin(["nan", "null", "none"])


def _category(value):
    """Return a category code as text, so the widget reads it as a category."""
    if value is None or isinstance(value, str):
        return value
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _check_tracks(tracks, types):
    """Raise when a track names a column the widget would not draw.

    The widget swaps such a track to another column, so the log would show
    a different measurement from the one asked for.
    """
    numeric = baselode.drill.columns.DISPLAY_NUMERIC
    categorical = baselode.drill.columns.DISPLAY_CATEGORICAL
    for track in tracks:
        needs = [(track["property"], (numeric, categorical))]
        needs += [(column, (numeric,)) for column in track.get("multiProps", [])]
        needs += [(column, (numeric, categorical)) for column in track.get("propertyOptions", [])]
        if "colorBy" in track:
            needs.append((track["colorBy"], (categorical,)))
        for column, allowed in needs:
            found = types.get(column, baselode.drill.columns.DISPLAY_HIDDEN)
            if found in allowed:
                continue
            if found == baselode.drill.columns.DISPLAY_HIDDEN:
                reason = "has no values for this hole"
            elif found == baselode.drill.columns.DISPLAY_COMMENT:
                reason = "is a free-text comment column, which chat strip logs cannot draw yet"
            else:
                reason = f"holds {found} values; {' or '.join(allowed)} are needed here"
            raise ValueError(f"track column {column!r} {reason}")


def _strip_log_plan(frame, tracks):
    """Work out the tracks of a strip log and the columns its rows carry.

    Parameters
    ----------
    frame : pandas.DataFrame
        Every row the strip log draws (for several holes, all of them).
    tracks : list or None
        As for ``strip_log_payload``.

    Returns
    -------
    dict
        ``tracks`` (the payload's tracks), ``depth_columns``, ``columns``,
        ``numeric`` (columns sent as numbers), ``colour_columns`` and
        ``categorical`` (columns read as categories).

    Raises
    ------
    ValueError
        As for ``strip_log_payload``.
    """
    from_column, to_column = baselode.datamodel.FROM, baselode.datamodel.TO
    depth_column = baselode.datamodel.DEPTH
    if from_column in frame.columns and to_column in frame.columns:
        depth_columns = [from_column, to_column]
        # The widget places rows with a missing bound at their depth.
        if depth_column in frame.columns:
            depth_columns.append(depth_column)
    elif depth_column in frame.columns:
        depth_columns = [depth_column]
    else:
        raise ValueError("intervals need from and to columns, or a depth column")

    # Repeated column names are ambiguous; they are reported if a track uses them.
    unique = frame.loc[:, ~frame.columns.duplicated(keep=False)]
    classified = baselode.drill.columns.classify_columns(unique)["by_type"]
    # Dip and alpha are tadpole columns in Python; the chat widget draws them
    # as numeric tracks.
    numeric_types = (baselode.drill.columns.DISPLAY_NUMERIC, baselode.drill.columns.DISPLAY_TADPOLE)
    display_types = {}
    for column, kind in classified.items():
        if kind != baselode.drill.columns.DISPLAY_HIDDEN and _holds_booleans(unique[column]):
            # True/False reach the widget as JSON booleans, which it reads as
            # categories.
            display_types[column] = baselode.drill.columns.DISPLAY_CATEGORICAL
        elif kind in numeric_types:
            display_types[column] = baselode.drill.columns.DISPLAY_NUMERIC
        elif kind == baselode.drill.columns.DISPLAY_CATEGORICAL:
            display_types[column] = kind
    if tracks is None:
        tracks = list(display_types)
        if not tracks:
            raise ValueError("intervals have no numeric or categorical columns with data to plot")
    built = [_track(spec, display_types) for spec in tracks]
    if not built:
        raise ValueError("a strip log needs at least one track")

    columns = []
    for track in built:
        for key in ("property", "colorBy"):
            if key in track:
                columns.append(track[key])
        columns.extend(track.get("multiProps", []))
        columns.extend(track.get("propertyOptions", []))
    columns = list(dict.fromkeys(columns))
    _require_columns(frame, columns, "track column")

    # Categorical bands draw only rows with to > from.  A categorical track
    # whose values sit on no such row is drawn as a point log at each row's
    # depth instead of as an empty track.
    if from_column in depth_columns:
        tops = pd.to_numeric(frame[from_column], errors="coerce")
        spans = pd.to_numeric(frame[to_column], errors="coerce") > tops
    else:
        spans = pd.Series(False, index=frame.index)
    for track in built:
        if track["displayType"] != "categorical" or track.get("chartType", "categorical") != "categorical":
            continue
        if not (_category_present(frame[track["property"]]) & spans).any():
            track["chartType"] = "point-log"

    # One column is sent one way: as numbers, or as text for categories.
    colour_columns = {track["colorBy"] for track in built if "colorBy" in track}
    as_numbers, as_categories = set(), set(colour_columns)
    for track in built:
        if track["displayType"] == "numeric":
            as_numbers.update([track["property"], *track.get("multiProps", [])])
        else:
            as_categories.add(track["property"])
    clashes = sorted(as_numbers & as_categories)
    if clashes:
        raise ValueError(
            f"column {clashes[0]!r} is used both as numbers and as categories (a categorical "
            "track or colour_by); copy it to another column name for one of them"
        )
    hidden = [column for column in columns if column.lower().strip() in baselode.drill.columns.HIDDEN_COLUMNS]
    if hidden:
        raise ValueError(
            f"cannot plot depth, coordinate or id columns ({', '.join(hidden)}); "
            "copy them to another column name first"
        )

    # Numbers stored as text plot as numbers; other text in a numeric-only
    # column becomes None.  Columns any track reads as categories keep text.
    categorical = set()
    for track in built:
        if track["displayType"] == "categorical":
            categorical.add(track["property"])
        if "colorBy" in track:
            categorical.add(track["colorBy"])
    numeric = [
        column for column in columns
        if column not in categorical and display_types.get(column) == baselode.drill.columns.DISPLAY_NUMERIC
    ]

    return {
        "tracks": built,
        "depth_columns": depth_columns,
        "columns": columns,
        "numeric": numeric,
        "colour_columns": colour_columns,
        "categorical": categorical,
    }


def _strip_log_points(frame, plan, max_points):
    """Rows of one hole as the widget reads them, merged to ``max_points``.

    Parameters
    ----------
    frame : pandas.DataFrame
        The hole's rows.
    plan : dict
        From ``_strip_log_plan``.
    max_points : int or None
        Merge neighbouring rows so at most this many remain.

    Returns
    -------
    list of dict
    """
    depth_columns = plan["depth_columns"]
    points = _records(frame, [*depth_columns, *plan["columns"]], numeric=[*depth_columns, *plan["numeric"]])
    for point in points:
        for column in plan["colour_columns"]:
            point[column] = _category(point[column])
    if max_points is not None:
        points = baselode.tool_ui.limits.merge_strip_log_points(
            points, max_points, categorical=sorted(plan["categorical"]),
        )
    return points


def _strip_log_options(payload, plan, property_meta, depth_range, default_depth_range,
                       allow_property_selection, allow_chart_type_selection, show_legend):
    """Set the options a single- and multi-hole strip log share."""
    payload["tracks"] = plan["tracks"]
    if property_meta:
        payload["propertyMeta"] = {
            str(column): {key: value for key, value in dict(meta).items() if value is not None}
            for column, meta in property_meta.items()
        }
    for key, value in (("depthRange", depth_range), ("defaultDepthRange", default_depth_range)):
        if value is not None:
            top, bottom = value
            payload[key] = [float(top), float(bottom)]
    _set(payload, "allowPropertySelection", allow_property_selection, bool)
    _set(payload, "allowChartTypeSelection", allow_chart_type_selection, bool)
    _set(payload, "showLegend", show_legend, bool)


def strip_log_payload(intervals, hole_id=None, tracks=None, title=None, *,
                      property_meta=None, depth_range=None, default_depth_range=None,
                      allow_property_selection=None, allow_chart_type_selection=None,
                      show_legend=None, template=None, height=None, show_mode_bar=None,
                      metadata=None, result_id=None, max_points=None):
    """Return a ``baselode_strip_log`` payload for one drillhole.

    Parameters
    ----------
    intervals : pandas.DataFrame
        Downhole rows with ``from`` and ``to`` (metres) or a single
        ``depth`` (kept too, for rows missing a bound), plus one column per
        property.  Rows for other holes are
        dropped when ``hole_id`` is given.
    hole_id : str, optional
        Hole to draw.  Needed when ``intervals`` holds more than one hole
        in its ``hole_id`` column.
    tracks : list, optional
        Tracks left to right.  Each is a column name or a dict of track
        options, in snake_case or the payload's camelCase
        (``{"property": "cu_ppm", "chart_type": "bar", "log_scale": True}``).
        ``display_type`` defaults to categorical for the ``categorical`` and
        ``point-log`` chart types, else numeric for columns holding numbers
        and categorical otherwise.  A categorical track with no value on a
        row where ``to`` > ``from`` is drawn as a point log.
        ``property_options`` always starts with the track's own property.  Defaults to one track per numeric or
        categorical column with data, in column order.
    title : str, optional
        Heading text.
    property_meta : dict, optional
        Column to ``{"label", "unit", "sourceAttribute"}``.
    depth_range, default_depth_range : tuple of float, optional
        ``(top, bottom)`` in metres: a window the caller sets, or the first
        window the user can zoom from.
    allow_property_selection, allow_chart_type_selection, show_legend : bool, optional
        On every track: a property picker; a settings button for the chart
        type and display options (colour, steps and fill, log scale,
        patterns, start at 0), shown unless set to ``False``; the legend.
    template, height, show_mode_bar, result_id : optional
        As for ``scatter_plot_payload``.
    metadata : dict, optional
        Extra facts about the hole, such as project or collar coordinates.
    max_points : int, optional
        Merge neighbouring rows so at most this many remain, never across
        an unsampled gap (see ``baselode.tool_ui.limits.merge_strip_log_points``,
        which raises ``ValueError`` when the gaps leave more runs than this).  Without it,
        more rows than the recommended size (1,000) give a
        ``ToolUiSizeWarning``.

    Returns
    -------
    dict

    Raises
    ------
    ValueError
        When there are no depth columns, the hole is ambiguous or missing, a
        track names a missing column, or a track plots a depth, coordinate
        or id column (the widget cannot; copy it to another name first).
    """
    _require_frame(intervals)
    frame = intervals
    hole_column = baselode.datamodel.HOLE_ID
    if hole_column in frame.columns:
        if hole_id is not None:
            frame = frame[frame[hole_column].notna() & (frame[hole_column].astype(str) == str(hole_id))]
            if frame.empty:
                raise ValueError(f"no rows for hole {hole_id!r}")
        else:
            holes = frame[hole_column].dropna().astype(str).unique()
            if len(holes) != 1:
                raise ValueError(
                    f"intervals hold {len(holes)} holes; pass hole_id to choose one"
                )
            hole_id = holes[0]
            # Rows with no hole id belong to no hole: leave them out.
            frame = frame[frame[hole_column].notna() & (frame[hole_column].astype(str) == hole_id)]
    if hole_id is None:
        raise ValueError("pass hole_id: intervals have no hole_id column")

    plan = _strip_log_plan(frame, tracks)
    _limit("strip-log", "points", len(frame), max_points, "rows", "max_points")
    points = _strip_log_points(frame, plan, max_points)
    _check_tracks(plan["tracks"], baselode.tool_ui.limits.strip_log_column_types(points))

    payload = _base(result_id, title, template, height, show_mode_bar)
    hole = {"id": str(hole_id), "points": points}
    if metadata:
        hole["metadata"] = {str(key): json_value(value) for key, value in metadata.items()}
    payload["hole"] = hole
    _strip_log_options(payload, plan, property_meta, depth_range, default_depth_range,
                       allow_property_selection, allow_chart_type_selection, show_legend)
    return json_value(payload)


def strip_log_grid_payload(intervals, hole_ids=None, tracks=None, title=None, *,
                           hole_labels=None, metadata=None, property_meta=None,
                           depth_range=None, default_depth_range=None,
                           allow_property_selection=None, allow_chart_type_selection=None,
                           show_legend=None, template=None, height=None, show_mode_bar=None,
                           result_id=None, max_points=None):
    """Return a ``baselode_strip_log_grid`` payload: several holes side by side.

    Every hole is drawn with the same tracks against one depth axis, so the
    widget suits comparing or correlating holes.

    Parameters
    ----------
    intervals : pandas.DataFrame
        Downhole rows with a ``hole_id`` column, ``from`` and ``to``
        (metres) or a single ``depth``, plus one column per property.
    hole_ids : list of str, optional
        Holes to draw, left to right.  Defaults to every hole, in the order
        each first appears.
    tracks : list, optional
        As for ``strip_log_payload``; chosen from the rows of every hole.
    title : str, optional
        Heading text.
    hole_labels : dict, optional
        Hole id to column heading.
    metadata : dict, optional
        Hole id to a dict of extra facts about that hole.
    property_meta, depth_range, default_depth_range, allow_property_selection, allow_chart_type_selection, show_legend : optional
        As for ``strip_log_payload``; they apply to every hole.
    template, height, show_mode_bar, result_id : optional
        As for ``scatter_plot_payload``.
    max_points : int, optional
        Rows across all holes: each hole's neighbouring rows are merged so it
        keeps at most an equal share.  Without it, more rows or holes than
        recommended (3,000 rows, 10 holes) give a ``ToolUiSizeWarning``.

    Returns
    -------
    dict

    Raises
    ------
    ValueError
        When there is no ``hole_id`` column, a hole has no rows, or for the
        reasons ``strip_log_payload`` gives.
    """
    _require_frame(intervals)
    hole_column = baselode.datamodel.HOLE_ID
    if hole_column not in intervals.columns:
        raise ValueError(f"intervals need a {hole_column} column")
    hole_text = intervals[hole_column].astype(str)
    present = intervals[hole_column].notna() & (hole_text.str.strip() != "")
    if hole_ids is None:
        hole_ids = list(dict.fromkeys(hole_text[present]))
        if not hole_ids:
            raise ValueError("intervals hold no rows with a hole id")
    else:
        hole_ids = [str(hole) for hole in hole_ids]
        if not hole_ids:
            raise ValueError("pass at least one hole id")
        if any(not hole.strip() for hole in hole_ids):
            raise ValueError("hole ids must not be empty")
        repeated = sorted({hole for hole in hole_ids if hole_ids.count(hole) > 1})
        if repeated:
            raise ValueError(f"hole {repeated[0]!r} is listed more than once")
    frames = {}
    for hole in hole_ids:
        rows = intervals[present & (hole_text == hole)]
        if rows.empty:
            raise ValueError(f"no rows for hole {hole!r}")
        frames[hole] = rows

    if max_points is not None:
        if isinstance(max_points, bool) or not isinstance(max_points, (int, np.integer)) or max_points < 1:
            raise ValueError("max_points must be a whole number of at least 1")
        if max_points < len(hole_ids):
            raise ValueError(
                f"max_points={max_points} is less than the {len(hole_ids)} holes; "
                "each hole needs at least one row"
            )

    combined = pd.concat(frames.values())
    plan = _strip_log_plan(combined, tracks)
    recommended_holes = baselode.tool_ui.limits.size_limits()["strip-log-grid"]["holes"]
    if len(hole_ids) > recommended_holes:
        warnings.warn(
            f"{len(hole_ids)} holes is more than the {recommended_holes} recommended for a "
            f"strip-log-grid payload; pass hole_ids with at most {recommended_holes} holes",
            baselode.tool_ui.limits.ToolUiSizeWarning,
            stacklevel=2,
        )
    _limit("strip-log-grid", "points", len(combined), max_points, "rows", "max_points")
    share = None if max_points is None else int(max_points) // len(hole_ids)
    holes = []
    for hole in hole_ids:
        entry = {"id": hole}
        if hole_labels and hole in hole_labels:
            entry["label"] = str(hole_labels[hole])
        entry["points"] = _strip_log_points(frames[hole], plan, share)
        if metadata and metadata.get(hole):
            entry["metadata"] = {str(key): json_value(value) for key, value in metadata[hole].items()}
        holes.append(entry)
    # The widget reads column types from every hole's rows together.
    every_point = [point for entry in holes for point in entry["points"]]
    _check_tracks(plan["tracks"], baselode.tool_ui.limits.strip_log_column_types(every_point))

    payload = _base(result_id, title, template, height, show_mode_bar)
    payload["holes"] = holes
    _strip_log_options(payload, plan, property_meta, depth_range, default_depth_range,
                       allow_property_selection, allow_chart_type_selection, show_legend)
    return json_value(payload)


BASEMAPS = ("satellite", "none")


def _widget_knows_epsg(code):
    """Whether the widget's coordinate conversion (proj4) knows an EPSG code.

    The JavaScript package registers WGS84, Web Mercator, GDA94, GDA2020,
    AGD66 and AGD84 with their MGA and AMG zones, and the WGS84 UTM zones.
    """
    if code in (4326, 3857, 4283, 7844, 4202, 4203):
        return True
    if any(base + 49 <= code <= base + 58 for base in (28300, 7800, 20200, 20300)):
        return True
    return 32601 <= code <= 32660 or 32701 <= code <= 32760


def _parse_crs(crs):
    try:
        return pyproj.CRS.from_user_input(crs)
    except pyproj.exceptions.CRSError as error:
        raise ValueError(f"unknown crs {crs!r}: {error}") from error


def _widget_crs(crs):
    """Return ``EPSG:N`` when the widget can convert the CRS itself, else None.

    Parameters
    ----------
    crs : pyproj.CRS

    Returns
    -------
    str or None
    """
    code = crs.to_epsg()
    return f"EPSG:{code}" if code is not None and _widget_knows_epsg(code) else None


def _frame_crs(frame):
    """The one CRS a frame's ``crs`` column holds, or None."""
    if baselode.datamodel.CRS not in frame.columns:
        return None
    codes = frame[baselode.datamodel.CRS].dropna().unique()
    if len(codes) != 1:
        return None
    code = codes[0]
    # A numeric column with gaps holds EPSG codes as floats, e.g. 28350.0.
    if isinstance(code, (float, np.floating)) and float(code).is_integer():
        return int(code)
    return code


def _finite_pairs(frame, x, y):
    """A boolean Series: rows whose x and y are finite numbers."""
    xs = pd.to_numeric(frame[x], errors="coerce").to_numpy(dtype=float, na_value=np.nan)
    ys = pd.to_numeric(frame[y], errors="coerce").to_numpy(dtype=float, na_value=np.nan)
    return pd.Series(np.isfinite(xs) & np.isfinite(ys), index=frame.index)


def _placeable(frame, x, y, crs):
    """How many rows have x and y that land on the widget's map in the given CRS."""
    usable = _finite_pairs(frame, x, y)
    xs = pd.to_numeric(frame.loc[usable, x]).to_numpy(dtype=float)
    ys = pd.to_numeric(frame.loc[usable, y]).to_numpy(dtype=float)
    if crs is not None:
        try:
            transformer = pyproj.Transformer.from_crs(_parse_crs(crs), "EPSG:4326", always_xy=True)
        except ValueError:
            return 0
        xs, ys = transformer.transform(xs, ys)
        xs, ys = np.asarray(xs, dtype=float), np.asarray(ys, dtype=float)
    return int((np.isfinite(xs) & np.isfinite(ys) & (np.abs(xs) <= 180) & (np.abs(ys) <= _MAX_LATITUDE)).sum())


def _id_text(values):
    """Hole ids as text; whole numbers a column holds as floats lose the .0."""
    def text(value):
        if isinstance(value, (float, np.floating)) and float(value).is_integer():
            return str(int(value))
        return str(value)
    # Object dtype first: a nullable Int64 column would map through floats
    # and merge integers beyond 2**53.
    return values.astype(object).map(text, na_action="ignore")


def _looks_projected(frame, x, y):
    usable = _finite_pairs(frame, x, y)
    xs = pd.to_numeric(frame.loc[usable, x])
    ys = pd.to_numeric(frame.loc[usable, y])
    return bool(xs.abs().gt(180).any() or ys.abs().gt(90).any())


# How deep the positions sit in each GeoJSON geometry's coordinates.
_GEOMETRY_DEPTH = {"Point": 0, "MultiPoint": 1, "LineString": 1, "MultiLineString": 2,
                   "Polygon": 2, "MultiPolygon": 3}
_LINE_TYPES = ("LineString", "MultiLineString")
_POLYGON_TYPES = ("Polygon", "MultiPolygon")
# The widget's map stops short of the poles (Web Mercator's limit).
_MAX_LATITUDE = 85.0511


def _finite_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _position(node):
    """A position as ``[x, y]``, or None when x or y is not a finite number.

    The map is a plan view: any z or measure is dropped.
    """
    if not isinstance(node, (list, tuple)) or len(node) < 2:
        return None
    x, y = json_value(node[0]), json_value(node[1])
    return [float(x), float(y)] if _finite_number(x) and _finite_number(y) else None


def _clean_geometry(geometry):
    """A GeoJSON geometry with plain 2D positions, or None when it can't be drawn.

    Parameters
    ----------
    geometry : dict or None
        A Point, MultiPoint, LineString, MultiLineString, Polygon or
        MultiPolygon.

    Returns
    -------
    dict or None
        Positions repeated straight after themselves in a line or ring are
        dropped, and rings are closed (the first position repeated at the
        end when it is not).  None for a missing or empty geometry, a
        position without finite x and y, a line of fewer than two distinct
        positions or a ring of fewer than three.
    """
    if not isinstance(geometry, dict) or geometry.get("type") not in _GEOMETRY_DEPTH:
        return None
    kind = geometry["type"]
    ring_depth = 1 if kind in _POLYGON_TYPES else None

    def walk(node, depth):
        if depth == 0:
            return _position(node)
        if not isinstance(node, (list, tuple)) or not node:
            return None
        children = [walk(child, depth - 1) for child in node]
        if any(child is None for child in children):
            return None
        if depth == 1 and kind not in ("MultiPoint",):
            # A position repeated straight after itself adds nothing.
            children = [child for at, child in enumerate(children) if not at or child != children[at - 1]]
        if depth == ring_depth:
            if children[0] != children[-1]:
                children.append(list(children[0]))
            distinct = len({tuple(child) for child in children})
            return children if len(children) >= 4 and distinct >= 3 else None
        if depth == 1 and kind in _LINE_TYPES and len(children) < 2:
            return None
        return children

    coordinates = walk(geometry.get("coordinates"), _GEOMETRY_DEPTH[kind])
    return None if coordinates is None else {"type": kind, "coordinates": coordinates}


def _positions(geometry):
    """Every position of a clean geometry, as a flat list."""
    def walk(node, depth):
        return [node] if depth == 0 else [position for child in node for position in walk(child, depth - 1)]
    return walk(geometry["coordinates"], _GEOMETRY_DEPTH[geometry["type"]])


def _lines_of(geometry):
    """The lines of a clean LineString or MultiLineString."""
    if geometry["type"] == "LineString":
        return [geometry["coordinates"]]
    return list(geometry["coordinates"]) if geometry["type"] == "MultiLineString" else []


def _thin_path(path, keep):
    """Return at most *keep* positions of a path, evenly spaced, with both ends."""
    if len(path) <= keep:
        return path
    step = (len(path) - 1) / (keep - 1)
    return [path[round(index * step)] for index in range(keep)]


def _thin_closed(path, keep):
    """Return *keep* positions of a closed path: its ends, and between them
    positions that differ from the ends and from each other where the path
    has them, evenly spaced along it.

    *keep* is at least 4 and less than ``len(path)``.
    """
    inside = keep - 2
    seen = {tuple(path[0])}
    distinct = []
    for at in range(1, len(path) - 1):
        if tuple(path[at]) not in seen:
            seen.add(tuple(path[at]))
            distinct.append(at)
    if len(distinct) >= inside:
        # Evenly spaced around the whole loop: for each mark, the nearest
        # distinct position not already taken.
        chosen = set()
        for index in range(1, inside + 1):
            mark = index * (len(path) - 1) / (inside + 1)
            chosen.add(min((at for at in distinct if at not in chosen), key=lambda at: abs(at - mark)))
    else:
        # Every distinct position, and evenly spaced others to fill.
        chosen = set(distinct)
        others = [at for at in range(1, len(path) - 1) if at not in chosen]
        step = len(others) / (inside - len(chosen))
        chosen.update(others[int(index * step)] for index in range(inside - len(chosen)))
    return [path[0], *(path[at] for at in sorted(chosen)), path[-1]]


def _thin_lines(features, max_vertices):
    """Thin lines to at most *max_vertices* positions in all, in place.

    Points and polygons are kept whole; every line keeps both ends (a
    closed line four positions), and the positions between share what the
    budget leaves, evenly spaced along each line.

    Raises
    ------
    ValueError
        When the budget cannot keep every point and polygon position, both
        ends of every open line and four positions of every closed one.
    """
    total = sum(len(_positions(feature["geometry"])) for feature in features)
    if total <= max_vertices:
        return
    lines = [line for feature in features for line in _lines_of(feature["geometry"])]
    # An open line keeps its two ends; a closed one (ending where it
    # starts) keeps four positions, three of them distinct, so it still
    # has length.
    floors = [min(len(line), 4) if line[0] == line[-1] else 2 for line in lines]
    kept = total - sum(len(line) for line in lines)
    least = kept + sum(floors)
    if max_vertices < least:
        raise ValueError(f"max_vertices={max_vertices} cannot keep every point and polygon and both ends of "
                         f"every line (four positions of a closed line); allow at least {least}")
    spare = max_vertices - least
    between = sum(len(line) - floor for line, floor in zip(lines, floors))
    for line, floor in zip(lines, floors):
        share = int(spare * (len(line) - floor) / between) if between else 0
        keep = floor + share
        if len(line) > keep:
            closed = line[0] == line[-1] and keep >= 4
            line[:] = _thin_closed(list(line), keep) if closed else _thin_path(list(line), keep)


def _point_columns(frame, x, y, crs):
    """Return the x and y columns and their CRS (None for longitude and latitude).

    Without x and y, uses easting and northing when their CRS is known and
    they place at least as many rows as longitude and latitude, else
    longitude and latitude.  Columns other than longitude and latitude take
    the frame's ``crs`` column when no crs is given.
    """
    if (x is None) != (y is None):
        raise ValueError("give both x and y, or neither")
    columns = set(frame.columns)
    easting, northing = baselode.datamodel.EASTING, baselode.datamodel.NORTHING
    longitude, latitude = baselode.datamodel.LONGITUDE, baselode.datamodel.LATITUDE
    if x is None:
        has_projected = {easting, northing} <= columns
        has_geographic = {longitude, latitude} <= columns
        projected_crs = crs if crs is not None else _frame_crs(frame)
        geographic = _placeable(frame, longitude, latitude, None) if has_geographic else 0
        # Without a crs, eastings can't be placed; with one, compare the
        # rows each pair places once converted.
        projected = (_placeable(frame, easting, northing, projected_crs)
                     if has_projected and projected_crs is not None else 0)
        if has_projected and (not has_geographic or (projected_crs is not None and projected >= geographic)
                              or (not geographic and not _finite_pairs(frame, longitude, latitude).any())):
            x, y = easting, northing
        elif has_geographic:
            x, y = longitude, latitude
        else:
            raise ValueError("no easting and northing, or longitude and latitude, columns; give x and y")
    _require_columns(frame, [x, y])
    if (x, y) == (longitude, latitude):
        # A crs given for eastings does not apply to longitude and latitude.
        if crs is not None and not _parse_crs(crs).is_geographic:
            crs = None
        return x, y, crs
    if crs is None:
        crs = _frame_crs(frame)
    if crs is None and ((x, y) == (easting, northing) or _looks_projected(frame, x, y)):
        raise ValueError("these coordinates look like eastings and northings, which need their crs, "
                         "e.g. crs='EPSG:28350'")
    return x, y, crs


def point_features(frame, x=None, y=None, crs=None):
    """Return a GeoDataFrame of points from a DataFrame's coordinate columns.

    Rows without finite coordinates are left out with a warning.  Use it to
    combine points, such as collars, with lines or polygons before
    ``map_payload``: ``pandas.concat([points, trace_lines(traces)])`` works
    when both are in the same coordinate system; otherwise convert one
    with ``GeoDataFrame.to_crs`` first.

    Parameters
    ----------
    frame : pandas.DataFrame
        One row per point, such as one per drillhole collar.
    x, y : str, optional
        Coordinate columns.  Default ``easting`` and ``northing`` when they
        hold coordinates and their crs is known, else ``longitude`` and
        ``latitude``.
    crs : str, int or pyproj.CRS, optional
        Coordinate system of x and y.  Projected coordinates default to the
        ``crs`` column when it holds one value; omit it for longitude and
        latitude.

    Returns
    -------
    geopandas.GeoDataFrame
        The rows with coordinates, every column kept, in the coordinate
        system of x and y.  The points are the ``geometry`` column; a
        ``geometry`` column of geometries already in the frame, such as
        ``load_collars`` makes, is replaced by them.

    Raises
    ------
    ValueError
        For missing columns, no row with coordinates, an unknown crs,
        projected coordinates without a crs, or a ``geometry`` column
        holding anything but geometries.
    """
    _require_frame(frame)
    x, y, crs = _point_columns(frame, x, y, crs)
    usable = _finite_pairs(frame, x, y)
    if not usable.any():
        raise ValueError("no row has coordinates that can be placed on the map")
    if not usable.all():
        warnings.warn(f"{int((~usable).sum())} rows without usable coordinates are left out", stacklevel=2)
    rows = frame.loc[usable]
    if "geometry" in rows.columns:
        # A geometry column of points (as load_collars makes) is the same
        # place, and is replaced; anything else would be lost, so ask.
        values = np.asarray(rows["geometry"].array, dtype=object)
        held = shapely.is_geometry(values) | pd.isna(rows["geometry"]).to_numpy()
        if not held.all():
            raise ValueError("the frame's geometry column holds values that are not geometries; rename it "
                             "before making points")
    rows = pd.DataFrame(rows).drop(columns="geometry", errors="ignore")
    points = geopandas.points_from_xy(pd.to_numeric(rows[x]).astype(float), pd.to_numeric(rows[y]).astype(float))
    return geopandas.GeoDataFrame(rows, geometry=points, crs=_parse_crs(crs) if crs is not None else "EPSG:4326")


def trace_lines(traces, hole_id=None, x=None, y=None, crs=None):
    """Return a GeoDataFrame of hole traces as lines, one per hole.

    Combine it with ``point_features`` of the collars to draw holes and
    their traces on one map: ``pandas.concat([points, lines])``, when
    both are in the same coordinate system (else ``to_crs`` one first).

    Parameters
    ----------
    traces : pandas.DataFrame
        Desurveyed trace rows: the hole id and its x and y, in order down
        each hole.
    hole_id : str, optional
        Hole id column (default ``hole_id``).
    x, y, crs : optional
        Coordinate columns and their system, as for ``point_features``.

    Returns
    -------
    geopandas.GeoDataFrame
        Columns ``hole_id`` (or the given name) and ``geometry``; holes with
        fewer than two positions are left out.

    Raises
    ------
    ValueError
        For missing columns, an unknown crs, or projected coordinates
        without a crs.
    """
    _require_frame(traces)
    hole_column = hole_id or baselode.datamodel.HOLE_ID
    _require_columns(traces, [hole_column], "trace column")
    x, y, crs = _point_columns(traces, x, y, crs)
    rows = traces.loc[_finite_pairs(traces, x, y), [hole_column, x, y]].copy()
    rows[hole_column] = _id_text(rows[hole_column])
    rows = rows[rows[hole_column].notna() & rows[hole_column].astype(str).str.strip().ne("")]
    holes = []
    lines = []
    for hole, group in rows.groupby(rows[hole_column], sort=False):
        positions = list(zip(pd.to_numeric(group[x]).astype(float), pd.to_numeric(group[y]).astype(float)))
        # A vertical hole has no length in plan.
        if len(set(positions)) >= 2:
            holes.append(hole)
            lines.append(shapely.geometry.LineString(positions))
    return geopandas.GeoDataFrame({hole_column: holes}, geometry=lines,
                                  crs=_parse_crs(crs) if crs is not None else "EPSG:4326")


def _feature_list(data):
    """The features of a GeoJSON FeatureCollection, or of a list of features."""
    features = data.get("features") if isinstance(data, dict) else data
    if not isinstance(features, (list, tuple)):
        raise TypeError("expected a GeoDataFrame, a DataFrame or a GeoJSON FeatureCollection")
    for feature in features:
        if not isinstance(feature, dict):
            raise TypeError("every GeoJSON feature must be a dict")
        geometry = feature.get("geometry")
        if isinstance(geometry, dict) and geometry.get("type") not in _GEOMETRY_DEPTH:
            raise ValueError(f"the map draws Point, MultiPoint, LineString, MultiLineString, Polygon and "
                             f"MultiPolygon geometries, not {geometry.get('type')!r}")
    return list(features)


def _scalar_properties(properties, dropped):
    """Properties the widget can show: text, numbers, booleans and None.

    Whole numbers beyond JavaScript's safe range become text.  Names of
    properties left out (lists, dicts, ...) are added to *dropped*.
    """
    if not isinstance(properties, dict):
        return {}
    out = {}
    for key, value in properties.items():
        value = json_value(value)
        if isinstance(value, int) and not isinstance(value, bool) and abs(value) > _MAX_SAFE_INTEGER:
            # Kept as text, so two such values stay two in the browser.
            value = str(value)
        if value is None or isinstance(value, (bool, int, float, str)):
            out[str(key)] = value
        else:
            dropped.add(str(key))
    return out


# Larger whole numbers lose their identity as JavaScript numbers.
_MAX_SAFE_INTEGER = 2 ** 53 - 1


def _feature_id(value):
    """A feature id as text or a finite number, or None when it is missing.

    Whole numbers beyond JavaScript's safe range are sent as text, so two
    ids stay two ids in the browser.
    """
    value = json_value(value)
    if isinstance(value, int) and not isinstance(value, bool) and abs(value) > _MAX_SAFE_INTEGER:
        return str(value)
    if isinstance(value, str) or _finite_number(value):
        return value
    return None


def _without_empty_holes(geometry):
    """A Polygon or MultiPolygon without empty interior rings."""
    if geometry.geom_type == "MultiPolygon":
        return shapely.geometry.MultiPolygon([_without_empty_holes(part) for part in geometry.geoms])
    if geometry.is_empty or not any(ring.is_empty for ring in geometry.interiors):
        return geometry
    return shapely.geometry.Polygon(geometry.exterior, [ring for ring in geometry.interiors if not ring.is_empty])


def _frame_geometries(frame):
    """The frame's geometries in 2D, LinearRings as LineStrings, without
    empty polygon holes or empty members of multipart geometries.

    Raises
    ------
    ValueError
        For geometries the map can't draw, such as GeometryCollection.
    """
    geometries = shapely.force_2d(np.asarray(frame.geometry.array, dtype=object))
    kinds = shapely.get_type_id(geometries)
    # Type ids 0 to 6: points, lines, rings and polygons, single or multipart.
    names = {geometry.geom_type for geometry in geometries[(kinds >= 0) & ~np.isin(kinds, range(7))]}
    if names:
        raise ValueError(f"the map draws points, lines and polygons, not {', '.join(sorted(names))}; "
                         "explode collections (GeoDataFrame.explode) or convert them first")
    # Each ring on its own: rings of different lengths can't be stacked.
    for at in np.flatnonzero(kinds == 2):
        geometries[at] = shapely.LineString(shapely.get_coordinates(geometries[at]))
    # Empty holes of a polygon are dropped.
    holed = (kinds == 3) & (shapely.get_num_interior_rings(geometries) > 0)
    for at in np.flatnonzero(holed | (kinds == 6)):
        geometries[at] = _without_empty_holes(geometries[at])
    # Empty members of a multipart geometry are dropped; one left with
    # none is missing.
    for at in np.flatnonzero(np.isin(kinds, [4, 5, 6])):
        parts = shapely.get_parts(geometries[at])
        empty = shapely.is_empty(parts)
        if empty.any():
            kept = parts[~empty]
            geometries[at] = type(geometries[at])(list(kept)) if len(kept) else None
    return geometries


def _collapsed(geometries):
    """Which geometries have nothing to draw in plan.

    A line without two distinct positions, or a polygon ring without
    three, as ``_clean_geometry`` would reject them.  Vectorised: one pass
    over every line and ring.

    Parameters
    ----------
    geometries : numpy.ndarray
        2D shapely geometries (or None).

    Returns
    -------
    numpy.ndarray
        One bool per geometry.
    """
    collapsed = np.zeros(len(geometries), dtype=bool)
    parts, owner = shapely.get_parts(geometries, return_index=True)
    kinds = shapely.get_type_id(parts)
    lines = kinds == 1
    polygons = kinds == 3
    rings, ring_part = shapely.get_rings(parts[polygons], return_index=True)
    pieces = np.concatenate([parts[lines], rings])
    if not len(pieces):
        return collapsed
    piece_owner = np.concatenate([owner[lines], owner[polygons][ring_part]])
    needed = np.concatenate([np.full(int(lines.sum()), 2), np.full(len(rings), 3)])
    coordinates, piece = shapely.get_coordinates(pieces, return_index=True)
    distinct = np.unique(np.column_stack([piece, coordinates]), axis=0)
    counts = np.bincount(distinct[:, 0].astype(int), minlength=len(pieces))
    collapsed[piece_owner[counts < needed]] = True
    return collapsed


def _placeable_rows(coordinates, index, rows, check):
    """Which rows have every position on the widget's map.

    Parameters
    ----------
    coordinates : numpy.ndarray
        (n, 2) positions as sent.
    index : numpy.ndarray
        The row of each position.
    rows : int
        Number of rows.
    check : pyproj.Transformer or None
        Converts the positions to longitude and latitude, or None when they
        are longitude and latitude.

    Returns
    -------
    numpy.ndarray
        One bool per row; a row without positions is not placeable.
    """
    xs, ys = coordinates[:, 0], coordinates[:, 1]
    if check is not None and len(xs):
        xs, ys = check.transform(xs, ys)
        xs, ys = np.asarray(xs, dtype=float), np.asarray(ys, dtype=float)
    good = np.isfinite(xs) & np.isfinite(ys) & (np.abs(xs) <= 180) & (np.abs(ys) <= _MAX_LATITUDE)
    bad = np.bincount(index[~good], minlength=rows) if len(index) else np.zeros(rows, dtype=int)
    has = np.bincount(index, minlength=rows) if len(index) else np.zeros(rows, dtype=int)
    return (bad == 0) & (has > 0)


def _sent_crs(source):
    """The crs to send and how to convert positions for it.

    Returns
    -------
    tuple
        ``(sent_crs, convert, check)``: the ``EPSG:N`` the widget converts
        itself, or None for longitude and latitude; a transformer to
        longitude and latitude for positions the widget can't convert, or
        None; and a transformer for checking where positions sent in
        ``sent_crs`` land, or None.
    """
    if source is None or source.equals(pyproj.CRS.from_epsg(4326)):
        return None, None, None
    to_geographic = pyproj.Transformer.from_crs(source, "EPSG:4326", always_xy=True)
    sent = _widget_crs(source)
    return (sent, None, to_geographic) if sent is not None else (None, to_geographic, None)


def _transform_xy(transformer):
    """A shapely.transform function converting (n, 2) positions."""
    def convert(coordinates):
        xs, ys = transformer.transform(coordinates[:, 0], coordinates[:, 1])
        return np.column_stack([np.asarray(xs, dtype=float), np.asarray(ys, dtype=float)])
    return convert


def _require_crs_for(coordinates, given):
    """Raise when no crs was given and every position is off the earth."""
    if given or not len(coordinates):
        return
    if not np.any((np.abs(coordinates[:, 0]) <= 180) & (np.abs(coordinates[:, 1]) <= 90)):
        raise ValueError("these coordinates look like eastings and northings, which need their crs, "
                         "e.g. crs='EPSG:28350'")


def _frame_payload_features(frame, crs, id_column, columns, numeric, max_features, seed):
    """Drawable GeoJSON features of a GeoDataFrame, sampled before they are built."""
    geometries = _frame_geometries(frame)
    if frame.crs is not None:
        source = frame.crs
    else:
        fallback = crs if crs is not None else _frame_crs(frame)
        source = _parse_crs(fallback) if fallback is not None else None
    sent_crs, convert, check = _sent_crs(source)
    present = ~(shapely.is_missing(geometries) | shapely.is_empty(geometries))
    present[present] = ~_collapsed(geometries[present])
    if convert is not None and present.any():
        geometries[present] = shapely.transform(geometries[present], _transform_xy(convert))
    coordinates, index = shapely.get_coordinates(geometries, return_index=True)
    _require_crs_for(coordinates, source is not None)
    drawable = np.flatnonzero(present & _placeable_rows(coordinates, index, len(frame), check))
    if len(drawable) < len(frame):
        warnings.warn(f"{len(frame) - len(drawable)} features without usable coordinates are left out",
                      stacklevel=3)
    if not len(drawable):
        raise ValueError("nothing has a position to place on the map")
    _limit("map", "features", len(drawable), max_features, "features", "max_features")
    if max_features is not None:
        drawable = drawable[baselode.tool_ui.limits.sample_indexes(len(drawable), max_features, seed)]
    selected = frame.iloc[drawable]
    rows = _records(selected, columns, numeric=numeric) if columns else [{} for _ in drawable]
    ids = _id_text(selected[id_column]) if id_column else None
    dropped = set()
    features = []
    for at, (row, values) in enumerate(zip(drawable, rows)):
        feature = {"type": "Feature"}
        feature_id = _feature_id(ids.iloc[at]) if ids is not None else None
        if feature_id is not None:
            feature["id"] = feature_id
        feature["geometry"] = _clean_geometry(json_value(shapely.geometry.mapping(geometries[row])))
        feature["properties"] = _scalar_properties(values, dropped)
        if feature["geometry"] is not None:
            features.append(feature)
    if not features:
        raise ValueError("nothing has a position to place on the map")
    return features, sent_crs, dropped


def _geojson_payload_features(data, crs, max_features, seed):
    """Drawable GeoJSON features of a FeatureCollection or list of features."""
    given = _feature_list(data)
    sent_crs, convert, check = _sent_crs(_parse_crs(crs) if crs is not None else None)
    candidates = []
    for feature in given:
        geometry = _clean_geometry(feature.get("geometry"))
        if geometry is not None and convert is not None:
            geometry = _clean_geometry(_converted(geometry, convert))
        if geometry is not None:
            candidates.append((feature, geometry))
    positions = [_positions(geometry) for _, geometry in candidates]
    coordinates = np.array([position for group in positions for position in group], dtype=float).reshape(-1, 2)
    index = np.repeat(np.arange(len(candidates)), [len(group) for group in positions])
    _require_crs_for(coordinates, crs is not None)
    placeable = _placeable_rows(coordinates, index, len(candidates), check)
    drawable = [candidate for candidate, ok in zip(candidates, placeable) if ok]
    if len(drawable) < len(given):
        warnings.warn(f"{len(given) - len(drawable)} features without usable coordinates are left out",
                      stacklevel=3)
    if not drawable:
        raise ValueError("nothing has a position to place on the map")
    _limit("map", "features", len(drawable), max_features, "features", "max_features")
    if max_features is not None:
        drawable = baselode.tool_ui.limits.sample_rows(drawable, max_features, seed)
    dropped = set()
    features = []
    for feature, geometry in drawable:
        out = {"type": "Feature"}
        feature_id = _feature_id(feature.get("id"))
        if feature_id is not None:
            out["id"] = feature_id
        out["geometry"] = geometry
        out["properties"] = _scalar_properties(feature.get("properties"), dropped)
        features.append(out)
    return features, sent_crs, dropped


def map_payload(data, x=None, y=None, crs=None, *, id_column=None, color_by=None, colour_map=None,
                color=None, size_by=None, label_by=None, labels=None, properties=None, basemap=None,
                title=None, subtitle=None, height=None, result_id=None, max_features=None,
                max_vertices=None, seed=0):
    """Return a ``baselode_map`` payload: points, lines and polygons on a map.

    Parameters
    ----------
    data : geopandas.GeoDataFrame, pandas.DataFrame or dict
        A GeoDataFrame of points, lines and polygons; a DataFrame of points
        with coordinate columns, such as one row per drillhole collar; or a
        GeoJSON FeatureCollection (or list of features).
    x, y : str, optional
        Coordinate columns of a DataFrame.  Default ``easting`` and
        ``northing`` when they hold coordinates and their crs is known,
        else ``longitude`` and ``latitude``.  Given for a GeoDataFrame,
        points are made from them instead of its geometry.
    crs : str, int or pyproj.CRS, optional
        Coordinate system of the positions.  A GeoDataFrame's own crs is
        used when it has one, else this, else its ``crs`` column when that
        holds one value; a DataFrame's projected coordinates default to its
        ``crs`` column; omit it for longitude and latitude.  Positions in a
        system the widget cannot convert itself (outside the Australian MGA
        and AMG zones and WGS84 UTM) are sent as longitude and latitude,
        converted by pyproj.
    id_column : str, optional
        Column whose values name the features (their GeoJSON ``id``, shown
        as labels).  Default ``hole_id`` when the frame has one.
    color_by : str, optional
        Property to colour features by: numbers on a colour ramp, text one
        colour per value.
    colour_map : str or dict, optional
        ``commodity``, ``lithology`` or a dict of value to CSS colour, for
        colouring ``color_by`` as categories.
    color : str, optional
        CSS colour of features not coloured by a property, including those
        without a ``color_by`` value.
    size_by : str, optional
        Numeric property to size points by.
    label_by : str, optional
        Property that names each feature, in place of its id.
    labels : bool, optional
        Write names beside points (the widget's default: 30 points or
        fewer, none sharing a position).
    properties : list of str, optional
        Further columns of a frame to send, shown when the user points at a
        feature.  A frame sends only these and the columns above.
    basemap : str, optional
        ``satellite`` (the widget's default) or ``none``.  An app can also
        choose its own map style for every map it shows.
    title, subtitle, height, result_id : optional
        Heading, smaller text under it, map height in pixels, and a stable
        id (a random UUID by default).
    max_features : int, optional
        Keep a seeded random sample of at most this many features, chosen
        from those that can be drawn.  Without it, more than the
        recommended number (5,000) gives a ``ToolUiSizeWarning``.
    max_vertices : int, optional
        Thin lines to at most this many positions in all, keeping both ends
        of each and spacing the rest evenly; points and polygons are kept
        whole.  Without it, more than the recommended number (50,000)
        gives a ``ToolUiSizeWarning``.
    seed : int, optional
        Seed for the feature sample (default 0).

    Returns
    -------
    dict
        Positions are ``[x, y]``: the map is a plan view, so elevations
        are dropped.  Rings are closed.  Property values that are not text,
        numbers or booleans are left out with a warning, as are features
        without a geometry or with a position off the widget's map.

    Raises
    ------
    ValueError
        For missing columns, nothing with a position, geometries the map
        can't draw, an unknown crs or basemap, projected coordinates
        without a crs, or a ``max_vertices`` too small to keep every point
        and polygon and both ends of every line.
    TypeError
        For data that is not a frame or GeoJSON.
    """
    if basemap is not None and basemap not in BASEMAPS:
        raise ValueError(f"unknown basemap {basemap!r}; expected one of {list(BASEMAPS)}")
    extra = [column for column in [color_by, size_by, label_by, *(properties or [])] if column]
    # Points from the coordinate columns of a DataFrame, or of a
    # GeoDataFrame when x and y are given (load_collars' geometry is
    # longitude and latitude).
    if isinstance(data, pd.DataFrame) and (not isinstance(data, geopandas.GeoDataFrame) or x or y):
        data = point_features(data, x, y, crs)
        crs = None
    if isinstance(data, geopandas.GeoDataFrame):
        if id_column is None and baselode.datamodel.HOLE_ID in data.columns:
            id_column = baselode.datamodel.HOLE_ID
        _require_columns(data, [column for column in [id_column, *extra] if column])
        features, sent_crs, dropped = _frame_payload_features(
            data, crs, id_column, [column for column in extra if column != data.geometry.name],
            [size_by] if size_by else [], max_features, seed)
    else:
        features, sent_crs, dropped = _geojson_payload_features(data, crs, max_features, seed)
    if dropped:
        warnings.warn(f"properties that are not text, numbers or booleans are left out: "
                      f"{', '.join(sorted(dropped))}", stacklevel=2)
    total = sum(len(_positions(feature["geometry"])) for feature in features)
    _limit("map", "vertices", total, max_vertices, "positions", "max_vertices")
    if max_vertices is not None:
        _thin_lines(features, max_vertices)
    payload = {"id": str(result_id) if result_id else str(uuid.uuid4())}
    _set(payload, "title", title, str)
    _set(payload, "subtitle", subtitle, str)
    payload["data"] = {"type": "FeatureCollection", "features": features}
    _set(payload, "crs", sent_crs)
    _set(payload, "colorBy", color_by)
    _set(payload, "colourMap", colour_map, _colour_map)
    _set(payload, "color", color, str)
    _set(payload, "sizeBy", size_by)
    _set(payload, "labelBy", label_by)
    _set(payload, "labels", labels, bool)
    _set(payload, "basemap", basemap)
    _set(payload, "height", height)
    return json_value(payload)


def _converted(geometry, transformer):
    """A clean geometry with every position converted to longitude and latitude.

    A position whose conversion fails becomes infinite, so cleaning the
    result again leaves the geometry out.
    """
    def convert(node, depth):
        if depth == 0:
            longitude, latitude = transformer.transform(node[0], node[1])
            return [float(longitude), float(latitude)]
        return [convert(child, depth - 1) for child in node]

    return {"type": geometry["type"],
            "coordinates": convert(geometry["coordinates"], _GEOMETRY_DEPTH[geometry["type"]])}
