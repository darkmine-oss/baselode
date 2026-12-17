# SPDX-License-Identifier: GPL-3.0-or-later

# Copyright (C) 2026 Darkmine Pty Ltd

"""Recommended Tool UI payload sizes and helpers to stay under them.

A Tool UI result goes into the chat transcript and usually back into the
model's context, so each widget has a recommended largest size (see
``size_limits``).  These are guidance, not checks: larger payloads still
validate and draw, but cost context and drawing time.

``sample_rows`` and ``merge_strip_log_points`` pick exactly the rows the
JavaScript helpers ``sampleBaselodeToolUiRows`` and
``mergeBaselodeStripLogPoints`` pick, so either side can thin a payload.
"""

import copy
import math
import re

import pandas as pd

import baselode.drill.columns
import baselode.tool_ui.definitions


class ToolUiSizeWarning(UserWarning):
    """A payload is larger than the widget's recommended size."""


def size_limits():
    """Return the recommended largest size of each widget's data.

    Returns
    -------
    dict
        Kind to limits: ``strip-log`` ``points`` (rows in ``hole.points``);
        ``3d-scene`` ``holes``, ``tracePoints`` (summed over all holes),
        ``stripLogs``, ``structures`` and ``blocks``; ``geophysics-raster``
        ``cells`` (per band); and ``rows`` for the five charts.  A fresh
        copy each call.
    """
    return copy.deepcopy(baselode.tool_ui.definitions._document()["sizeLimits"])


def _require_max(value, name):
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise ValueError(f"{name} must be a whole number of at least 1")


def _seeded_random(seed):
    """mulberry32, matching the JavaScript generator bit for bit."""
    state = seed & 0xFFFFFFFF

    def next_value():
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((state ^ (state >> 15)) * (state | 1)) & 0xFFFFFFFF
        t = ((t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return next_value


def sample_indexes(count, max_rows, seed=0):
    """Return a seeded random sample of row positions, in ascending order.

    Parameters
    ----------
    count : int
        Number of rows.
    max_rows : int
        Most rows to keep.
    seed : int, optional
        Same seed, same sample.

    Returns
    -------
    list of int
        All positions when ``count <= max_rows``.
    """
    _require_max(max_rows, "max_rows")
    if isinstance(count, bool) or not isinstance(count, int) or count < 0:
        raise ValueError("count must be a whole number")
    if isinstance(seed, bool) or not isinstance(seed, int):
        raise ValueError("seed must be a whole number")
    if count <= max_rows:
        return list(range(count))
    # Selection sampling (Knuth's algorithm S): one pass, exactly max_rows picks.
    random = _seeded_random(seed)
    picked = []
    for index in range(count):
        if len(picked) == max_rows:
            break
        if random() * (count - index) < max_rows - len(picked):
            picked.append(index)
    return picked


def sample_rows(rows, max_rows, seed=0):
    """Return a seeded random sample of at most ``max_rows`` rows, in order.

    Use it to thin chart rows; the chart builders take ``max_rows`` and do
    it for you.

    Parameters
    ----------
    rows : pandas.DataFrame or list
        Rows to sample.
    max_rows : int
        Most rows to keep.
    seed : int, optional
        Same rows and seed, same sample, in Python and JavaScript.

    Returns
    -------
    pandas.DataFrame or list
        Same type as ``rows``.
    """
    if isinstance(rows, pd.DataFrame):
        return rows.iloc[sample_indexes(len(rows), max_rows, seed)]
    if not isinstance(rows, (list, tuple)):
        raise TypeError("rows must be a pandas DataFrame or a list")
    return [rows[index] for index in sample_indexes(len(rows), max_rows, seed)]


def _finite(value):
    return (
        isinstance(value, (int, float)) and not isinstance(value, bool)
        and math.isfinite(value)
    )


def _present(value):
    return value is not None and not (isinstance(value, str) and not value.strip())


_MISSING_CATEGORY = re.compile(r"(nan|null|none)", re.IGNORECASE)


def _present_category(value):
    """The strip-log renderer skips the strings nan, null and none as missing."""
    return _present(value) and not (
        isinstance(value, str) and _MISSING_CATEGORY.fullmatch(value.strip())
    )


def _scalar(value):
    return isinstance(value, (str, int, float, bool))


def strip_log_column_types(points):
    """Classify columns as the strip-log widget does (JS ``classifyColumns``).

    Parameters
    ----------
    points : list of dict
        Serialised rows.

    Returns
    -------
    dict
        Column to ``numeric``, ``categorical``, ``comment`` or ``hidden``.
    """
    columns = dict.fromkeys(column for point in points for column in point)
    types = {}
    for column in columns:
        normalised = column.lower().strip()
        if normalised in baselode.drill.columns.HIDDEN_COLUMNS:
            types[column] = baselode.drill.columns.DISPLAY_HIDDEN
            continue
        present = [point.get(column) for point in points if _present(point.get(column))]
        if normalised in baselode.drill.columns.COMMENT_COLUMN_NAMES:
            types[column] = (
                baselode.drill.columns.DISPLAY_COMMENT
                if any(str(value) != "null" for value in present)
                else baselode.drill.columns.DISPLAY_HIDDEN
            )
        elif not present:
            types[column] = baselode.drill.columns.DISPLAY_HIDDEN
        elif any(_finite(value) for value in present):
            types[column] = baselode.drill.columns.DISPLAY_NUMERIC
        else:
            types[column] = baselode.drill.columns.DISPLAY_CATEGORICAL
    return types


def _sort_depth(point):
    """Intervals sort by from; other rows by their depth, else their from."""
    if _length(point) is not None:
        return point["from"]
    if _finite(point.get("depth")):
        return point["depth"]
    if _finite(point.get("from")):
        return point["from"]
    return math.inf


def _covered_length(intervals):
    """Metres covered by a set of intervals, counting overlaps once."""
    ordered = sorted(intervals, key=lambda point: (point["from"], point["to"]))
    total = 0
    start = None
    end = None
    for point in ordered:
        low, high = point["from"], point["to"]
        if end is None:
            start, end = low, high
        elif low > end:
            total += end - start
            start, end = low, high
        else:
            end = max(end, high)
    return 0 if end is None else total + (end - start)


def _length(point):
    low, high = point.get("from"), point.get("to")
    if _finite(low) and _finite(high) and high > low:
        return high - low
    return None


def _weights(rows):
    lengths = [_length(point) for point in rows]
    if all(length is not None for length in lengths):
        return lengths
    return [1] * len(rows)


def _first_given(group, key):
    return next(point for point in group if key in point)[key]


def _category_key(value):
    # JSON keeps true and 1 apart; Python dict keys would not.
    return (isinstance(value, bool), value)


def _sample_position(point):
    """Depth of a row that is not an interval: its depth, else its zero-length from."""
    return point["depth"] if _finite(point.get("depth")) else point["from"]


def _merge_group(group, types, samples=False):
    """Merge one group of rows.

    ``samples`` marks rows that are not intervals: several of them merge to
    one point at their mean depth, with no from or to, so they never make up
    an interval nobody measured.
    """
    merged = {}
    keys = dict.fromkeys(key for point in group for key in point)
    as_point = samples and len(group) > 1
    if as_point:
        keys.setdefault("depth")
    for key in keys:
        if as_point and key in ("from", "to"):
            merged[key] = None
        elif as_point and key == "depth":
            total = 0
            for point in group:
                total += _sample_position(point)
            merged[key] = total / len(group)
        elif key in ("from", "to", "depth"):
            values = [point[key] for point in group if _finite(point.get(key))]
            if not values:
                merged[key] = _first_given(group, key)
            elif key == "from":
                merged[key] = min(values)
            elif key == "to":
                merged[key] = max(values)
            else:
                total = 0
                for value in values:
                    total += value
                merged[key] = total / len(values)
        elif types.get(key) == baselode.drill.columns.DISPLAY_NUMERIC:
            rows = [point for point in group if _finite(point.get(key))]
            if not rows:
                merged[key] = None
                continue
            total = 0
            weight_sum = 0
            for point, weight in zip(rows, _weights(rows)):
                total += point[key] * weight
                weight_sum += weight
            merged[key] = total / weight_sum
        elif types.get(key) == baselode.drill.columns.DISPLAY_CATEGORICAL:
            rows = [point for point in group if _present_category(point.get(key))]
            if not rows:
                merged[key] = None
                continue
            by_value = {}
            for point in rows:
                by_value.setdefault(_category_key(point[key]), []).append(point)
            intervals = all(_length(point) is not None for point in rows)
            totals = {
                category: _covered_length(value_rows) if intervals else len(value_rows)
                for category, value_rows in by_value.items()
            }
            best = max(totals, key=totals.get)
            merged[key] = best[1]
        else:
            first = next((point for point in group if _present(point.get(key))), None)
            merged[key] = first[key] if first is not None else _first_given(group, key)
    return merged


def _positioned(point):
    """A row the renderer can place: an interval (from and to) or a depth."""
    return (_finite(point.get("from")) and _finite(point.get("to"))) or _finite(point.get("depth"))


def _sampled_runs(intervals):
    """Split sorted intervals where one starts below every interval above it."""
    runs = []
    run = []
    bottom = -math.inf
    for point in intervals:
        if run and point["from"] > bottom:
            runs.append(run)
            run = []
            bottom = -math.inf
        run.append(point)
        bottom = max(bottom, point["to"])
    if run:
        runs.append(run)
    return runs


def _group_size(runs, total, max_points):
    """Smallest group size giving at most ``max_points`` groups over all runs."""
    def groups(size):
        return sum(math.ceil(len(run) / size) for run in runs)

    low = math.ceil(total / max_points)
    high = max([len(run) for run in runs] + [1])
    if low >= high:
        return low
    while low < high:
        middle = (low + high) // 2
        if groups(middle) <= max_points:
            high = middle
        else:
            low = middle + 1
    return low


def merge_strip_log_points(points, max_points, categorical=None):
    """Merge neighbouring strip-log rows so at most ``max_points`` remain.

    Rows the renderer cannot place (no ``from`` and ``to``, and no
    ``depth``) are dropped.  Intervals are sorted by ``from`` and split
    where one starts below every interval above it, so no merged interval
    spans an unsampled gap.  Other rows (depths, zero-length intervals)
    merge only with each other, into a point at their mean depth with
    ``from`` and ``to`` set to ``None``.  Each run is joined in groups of
    one size, and the result is sorted by depth.  A merged interval spans
    its group (smallest ``from``,
    largest ``to``, mean ``depth``); numbers become the interval-length
    weighted mean (a plain mean for points); categories take
    the value covering the most depth; other columns keep their first
    value, as do columns holding lists or dicts.  Missing values, and the
    category strings ``nan``, ``null`` and ``none``, are skipped.
    ``strip_log_payload`` takes ``max_points`` and does this for you.

    Parameters
    ----------
    points : list of dict
        Rows of ``hole.points``.
    max_points : int
        Most rows to keep.
    categorical : list of str, optional
        Columns to merge as categories even when they hold numbers, such
        as the property of a categorical track with numeric codes.

    Returns
    -------
    list of dict
        A new list; the same rows when there are at most ``max_points``.

    Raises
    ------
    ValueError
        When the gaps leave more runs than ``max_points``.
    """
    if not isinstance(points, (list, tuple)):
        raise TypeError("points must be a list")
    _require_max(max_points, "max_points")
    if len(points) <= max_points:
        return list(points)
    if not all(isinstance(point, dict) for point in points):
        raise TypeError("every strip-log point must be a dict")
    ordered = sorted(
        ((index, point) for index, point in enumerate(points) if _positioned(point)),
        key=lambda item: (_sort_depth(item[1]), item[0]),
    )
    rows = [point for _, point in ordered]
    if categorical is None:
        categorical = []
    if not isinstance(categorical, (list, tuple)):
        raise TypeError("categorical must be a list of column names")
    types = strip_log_column_types(rows)
    for column in categorical:
        if column in types:
            types[column] = baselode.drill.columns.DISPLAY_CATEGORICAL
    for column in types:
        if any(_present(point.get(column)) and not _scalar(point.get(column)) for point in rows):
            types[column] = None
    # Intervals merge with intervals, within runs that have no gap; other rows
    # (depths, zero-length intervals) merge with each other as points.
    samples = [point for point in rows if _length(point) is None]
    runs = _sampled_runs([point for point in rows if _length(point) is not None])
    if samples:
        runs.append(samples)
    if len(runs) > max_points:
        raise ValueError(
            f"the rows form {len(runs)} runs separated by unsampled gaps; "
            f"max_points must be at least {len(runs)}"
        )
    size = _group_size(runs, len(rows), max_points)
    merged = [
        _merge_group(run[start:start + size], types, samples=run is samples)
        for run in runs
        for start in range(0, len(run), size)
    ]
    ordered = sorted(enumerate(merged), key=lambda item: (_sort_depth(item[1]), item[0]))
    return [point for _, point in ordered]
