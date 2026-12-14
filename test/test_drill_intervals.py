# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

import json
import pathlib

import pandas as pd
import pytest

import baselode.drill.intervals as intervals

# Cases shared with javascript/packages/baselode/tests/intervals.test.js.
CASES = json.loads((pathlib.Path(__file__).parent / "data" / "drill_interval_cases.json").read_text())["cases"]


def _table(rows):
    return pd.DataFrame(rows, columns=["hole_id", "from", "to", "grade"])


def _frame(rows):
    return pd.DataFrame(rows, columns=list(rows[0]) if rows else ["hole_id", "from", "to"])


def _run(case):
    call = case["call"]
    if call == "merge_tables":
        return intervals.merge_tables({name: _frame(rows) for name, rows in case["tables"].items()})
    df = _frame(case["rows"])
    if call == "split_at":
        return intervals.split_at(df, case["depths"])
    if call == "clip":
        return intervals.clip(df, from_depth=case["from_depth"], to_depth=case["to_depth"])
    return getattr(intervals, call)(df, **case.get("options", {}))


def _same(actual, expected):
    if expected is None:
        return actual is None or pd.isna(actual)
    if isinstance(expected, float):
        return actual == pytest.approx(expected, abs=1e-9)
    return actual == expected


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_shared_interval_case(case):
    result = _run(case)
    expected = case["expected"]
    if isinstance(result, pd.Series):
        assert list(result) == pytest.approx(expected, abs=1e-9)
        return
    records = result.to_dict("records")
    assert len(records) == len(expected), records
    for actual, want in zip(records, expected):
        for key, value in want.items():
            assert _same(actual[key], value), (key, actual, want)


def test_detect_gaps_empty_result_keeps_its_columns():
    df = _table([
        ("A", 0.0, 1.0, 0.1),
        ("A", 1.0, 2.0, 0.2),
    ])
    assert list(intervals.detect_gaps(df).columns) == ["hole_id", "from", "to", "length"]


def test_detect_overlaps_returns_positional_indices_for_non_default_index():
    df = _table([
        ("A", 0.0, 1.5, 0.1),
        ("A", 1.0, 2.0, 0.2),
    ])
    df.index = ["row-x", "row-y"]
    overlaps = intervals.detect_overlaps(df)
    assert len(overlaps) == 1
    assert overlaps.iloc[0]["first_index"] == 0
    assert overlaps.iloc[0]["second_index"] == 1
