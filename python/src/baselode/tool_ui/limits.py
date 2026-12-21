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
import decimal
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
        ``cells`` (per band); ``map`` ``features`` and
        ``vertices`` (positions summed over all features); and ``rows`` for the five charts.  A fresh copy
        each call.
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
    # Safe JavaScript integers only, so both languages use the same seed.
    if isinstance(seed, bool) or not isinstance(seed, int) or abs(seed) > 2 ** 53 - 1:
        raise ValueError("seed must be a whole number within +/-(2**53 - 1)")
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


# The strip-log renderer (JS buildIntervalPoints) reads a row's depths from
# the first of these keys that is given, and converts values with Number().
_FROM_KEYS = ("from", "samp_from", "sample_from", "fromdepth", "from_depth", "depth_from")
_TO_KEYS = ("to", "samp_to", "sample_to", "todepth", "to_depth", "depth_to")
_DEPTH_KEYS = ("depth", "md")
_POSITION_KEYS = frozenset(_FROM_KEYS + _TO_KEYS + _DEPTH_KEYS)

# JavaScript's whitespace, which Number() and String.prototype.trim() remove.
_JS_SPACE = (
    "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006"
    "\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
)
_JS_DECIMAL = re.compile(r"[+-]?(?:Infinity|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)", re.ASCII)
_JS_RADIX = re.compile(r"0(?:([xX])[0-9a-fA-F]+|([oO])[0-7]+|([bB])[01]+)", re.ASCII)
_MISSING_CATEGORY = re.compile(r"(nan|null|none)", re.IGNORECASE)


def _to_float(value):
    try:
        return float(value)
    except OverflowError:
        return math.inf if value > 0 else -math.inf


def _js_number(value):
    """JavaScript ``Number(value)`` for a JSON scalar; other values are NaN."""
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if isinstance(value, (int, float)):
        return _to_float(value)
    if not isinstance(value, str):
        return math.nan
    text = value.strip(_JS_SPACE)
    if not text:
        return 0.0
    if _JS_DECIMAL.fullmatch(text):
        return float(text)
    match = _JS_RADIX.fullmatch(text)
    if match:
        base = 16 if match.group(1) else 8 if match.group(2) else 2
        return _to_float(int(text[2:], base))
    return math.nan


def _js_number_text(value):
    """JavaScript ``String(number)``: shortest digits, JS exponent rules."""
    if math.isnan(value):
        return "NaN"
    if math.isinf(value):
        return "Infinity" if value > 0 else "-Infinity"
    if value == 0:
        return "0"
    sign = "-" if value < 0 else ""
    parts = decimal.Decimal(repr(abs(value))).normalize().as_tuple()
    digits = "".join(str(digit) for digit in parts.digits)
    count = len(digits)
    point = parts.exponent + count
    if count <= point <= 21:
        text = digits + "0" * (point - count)
    elif 0 < point <= 21:
        text = digits[:point] + "." + digits[point:]
    elif -6 < point <= 0:
        text = "0." + "0" * -point + digits
    else:
        exponent = point - 1
        mantissa = digits[0] + ("." + digits[1:] if count > 1 else "")
        text = f"{mantissa}e{'+' if exponent >= 0 else '-'}{abs(exponent)}"
    return sign + text


def _category_text(value):
    """A category as the renderer draws it (trimmed text), or None when skipped."""
    if isinstance(value, bool):
        text = "true" if value else "false"
    elif isinstance(value, (int, float)):
        text = _js_number_text(_to_float(value))
    elif isinstance(value, str):
        text = value
    else:
        return None
    text = text.strip(_JS_SPACE)
    if not text or _MISSING_CATEGORY.fullmatch(text):
        return None
    return text


def _first_given(point, keys):
    for key in keys:
        if point.get(key) is not None:
            return point[key]
    return None


def _placement(point):
    """Where the renderer draws a row: ``(top, bottom)``, or None when skipped."""
    top = _js_number(_first_given(point, _FROM_KEYS))
    bottom = _js_number(_first_given(point, _TO_KEYS))
    if not (math.isfinite(top) and math.isfinite(bottom)):
        depth = _js_number(_first_given(point, _DEPTH_KEYS))
        if math.isfinite(depth):
            top = bottom = depth
    if not (math.isfinite(top) and math.isfinite(bottom)) or bottom < top:
        return None
    return top, bottom


def _covered_length(rows):
    """Metres covered by a set of rows, counting overlaps once."""
    ordered = sorted(rows, key=lambda row: (row["top"], row["bottom"]))
    total = 0
    start = None
    end = None
    for row in ordered:
        if end is None:
            start, end = row["top"], row["bottom"]
        elif row["top"] > end:
            total += end - start
            start, end = row["top"], row["bottom"]
        else:
            end = max(end, row["bottom"])
    return 0 if end is None else total + (end - start)


def _merge_group(group, types, samples):
    """Merge placed rows (dicts with point, top and bottom).

    A lone row is kept as it is.  Several intervals become one interval
    (``from``, ``to``); several samples become one point at their mean depth
    (``depth``), so they never make up an interval nobody measured.  Their
    own depth keys are replaced.
    """
    if len(group) == 1:
        return dict(group[0]["point"])
    merged = {}
    if samples:
        total = 0
        for row in group:
            total += row["top"]
        merged["depth"] = total / len(group)
    else:
        low = math.inf
        high = -math.inf
        for row in group:
            low = min(low, row["top"])
            high = max(high, row["bottom"])
        merged["from"] = low
        merged["to"] = high
    keys = [
        key for key in dict.fromkeys(key for row in group for key in row["point"])
        if key not in _POSITION_KEYS
    ]
    for key in keys:
        if types.get(key) == baselode.drill.columns.DISPLAY_NUMERIC:
            total = 0
            weight_sum = 0
            count = 0
            for row in group:
                value = row["point"].get(key)
                if value is None or value == "":
                    continue
                number = _js_number(value)
                if not math.isfinite(number):
                    continue
                weight = 1 if samples else row["bottom"] - row["top"]
                total += number * weight
                weight_sum += weight
                count += 1
            merged[key] = total / weight_sum if count else None
        elif types.get(key) == baselode.drill.columns.DISPLAY_CATEGORICAL:
            by_text = {}
            for row in group:
                text = _category_text(row["point"].get(key))
                if text is None:
                    continue
                entry = by_text.setdefault(text, {"value": row["point"][key], "rows": []})
                entry["rows"].append(row)
            best = None
            best_weight = -math.inf
            for entry in by_text.values():
                covered = len(entry["rows"]) if samples else _covered_length(entry["rows"])
                if covered > best_weight:
                    best = entry["value"]
                    best_weight = covered
            merged[key] = best
        else:
            first = next((row for row in group if _present(row["point"].get(key))), None)
            if first is None:
                first = next(row for row in group if key in row["point"])
            merged[key] = first["point"][key]
    return merged


# Gaps smaller than this (1 micrometre) are floating-point noise, such as 3 * 0.1.
_GAP_TOLERANCE = 1e-6


def _sampled_runs(intervals):
    """Split intervals, sorted by top, where one starts below every interval above it."""
    runs = []
    run = []
    bottom = -math.inf
    for row in intervals:
        if run and row["top"] - bottom > _GAP_TOLERANCE:
            runs.append(run)
            run = []
            bottom = -math.inf
        run.append(row)
        bottom = max(bottom, row["bottom"])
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

    Rows are placed as the strip-log renderer places them: depths from
    ``from``/``to`` (or aliases such as ``samp_from``), else ``depth`` or
    ``md``, read as JavaScript's ``Number()`` reads them; a row the
    renderer skips (no depths, or ``to`` above ``from``) is dropped.
    Intervals are split where one starts below every interval above it, so
    no merged interval spans an unsampled gap.  Depth samples merge only
    with each other.  Each run is joined in groups of one size, and the
    result is sorted by depth.  A merged interval gets ``from``
    (shallowest) and ``to`` (deepest); merged samples get ``depth`` (mean);
    their old depth keys are dropped.  Numbers become the interval-length
    weighted mean (a plain mean for samples); categories take the value
    covering the most depth, counting overlaps once; other columns, and
    columns holding lists or dicts, keep their first value.  A row merged
    with no others is returned unchanged.  Missing values, and the category
    strings ``nan``, ``null`` and ``none``, are skipped.  The result matches
    JavaScript's ``mergeBaselodeStripLogPoints``.  ``strip_log_payload``
    takes ``max_points`` and does this for you.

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
    if categorical is None:
        categorical = []
    if not isinstance(categorical, (list, tuple)):
        raise TypeError("categorical must be a list of column names")
    placed = []
    for index, point in enumerate(points):
        place = _placement(point)
        if place is not None:
            placed.append({"point": point, "index": index, "top": place[0], "bottom": place[1]})
    placed.sort(key=lambda row: (row["top"], row["index"]))
    types = strip_log_column_types([row["point"] for row in placed])
    for column in categorical:
        if column in types:
            types[column] = baselode.drill.columns.DISPLAY_CATEGORICAL
    for column in types:
        if any(
            _present(row["point"].get(column)) and not _scalar(row["point"].get(column))
            for row in placed
        ):
            types[column] = None
    # Intervals merge with intervals, within runs that have no gap; depth
    # samples (and zero-length intervals) merge with each other.
    samples = [row for row in placed if row["bottom"] == row["top"]]
    runs = _sampled_runs([row for row in placed if row["bottom"] > row["top"]])
    if samples:
        runs.append(samples)
    if len(runs) > max_points:
        raise ValueError(
            f"the rows form {len(runs)} runs separated by unsampled gaps; "
            f"max_points must be at least {len(runs)}"
        )
    size = _group_size(runs, len(placed), max_points)
    merged = []
    for run in runs:
        for start in range(0, len(run), size):
            group = run[start:start + size]
            point = _merge_group(group, types, run is samples)
            # Sort by where the merged row is drawn: its top, or a merged sample's mean depth.
            top = point["depth"] if run is samples and len(group) > 1 else group[0]["top"]
            merged.append((top, len(merged), point))
    merged.sort(key=lambda item: (item[0], item[1]))
    return [point for _, _, point in merged]
