# Copyright (C) 2026 Darkmine Pty Ltd
# SPDX-License-Identifier: GPL-3.0-or-later

import json
import pathlib

import pandas as pd
import pytest

import baselode.drill.validate as validate


def _collar(rows):
    return pd.DataFrame(rows, columns=["hole_id", "easting", "northing", "elevation", "max_depth"])


def _survey(rows):
    return pd.DataFrame(rows, columns=["hole_id", "depth", "azimuth", "dip"])


def _assays(rows):
    return pd.DataFrame(rows, columns=["hole_id", "from", "to", "au_ppm"])


def _checks_with(report, name):
    return [issue for issue in report["issues"] if issue["check"] == name]


def test_clean_db_reports_no_issues():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([
        ("A", 0.0, 0.0, -90.0),
        ("A", 50.0, 0.0, -90.0),
    ])
    assays = _assays([("A", 0.0, 1.0, 0.1), ("A", 1.0, 2.0, 0.2)])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    assert report["summary"] == {"error": 0, "warning": 0, "info": 0}
    assert report["issues"] == []


def test_duplicate_hole_ids_in_collar_flagged_as_error():
    collar = _collar([
        ("A", 0.0, 0.0, 0.0, 100.0),
        ("A", 0.0, 0.0, 0.0, 100.0),
    ])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    report = validate.validate_drillhole_db(collar, survey)
    issues = _checks_with(report, "duplicate_hole_ids")
    assert len(issues) == 1
    assert issues[0]["severity"] == "error"
    assert issues[0]["hole_id"] == "A"


def test_single_station_survey_flagged_with_fix_recipe():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0)])
    report = validate.validate_drillhole_db(collar, survey)
    issues = _checks_with(report, "single_station_surveys")
    assert len(issues) == 1
    assert issues[0]["severity"] == "warning"
    assert "fix_single_station_surveys" in issues[0]["fix"]


def test_azimuth_out_of_range_flagged():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([
        ("A", 0.0, 400.0, -90.0),
        ("A", 100.0, 0.0, -90.0),
    ])
    report = validate.validate_drillhole_db(collar, survey)
    assert _checks_with(report, "azimuth_range")[0]["severity"] == "error"


def test_azimuth_360_flagged_by_default():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([
        ("A", 0.0, 360.0, -90.0),
        ("A", 100.0, 0.0, -90.0),
    ])
    report = validate.validate_drillhole_db(collar, survey)
    issues = _checks_with(report, "azimuth_range")
    assert len(issues) == 1
    assert "normalize_azimuth" in issues[0]["fix"]


def test_azimuth_360_accepted_when_full_circle_allowed():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([
        ("A", 0.0, 360.0, -90.0),
        ("A", 100.0, 0.0, -90.0),
    ])
    report = validate.validate_drillhole_db(collar, survey, allow_full_circle=True)
    assert _checks_with(report, "azimuth_range") == []


def test_azimuth_above_360_still_flagged_when_full_circle_allowed():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([
        ("A", 0.0, 360.1, -90.0),
        ("A", 100.0, 0.0, -90.0),
    ])
    report = validate.validate_drillhole_db(collar, survey, allow_full_circle=True)
    assert len(_checks_with(report, "azimuth_range")) == 1


def test_dip_out_of_range_flagged():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([
        ("A", 0.0, 0.0, -100.0),
        ("A", 100.0, 0.0, -90.0),
    ])
    report = validate.validate_drillhole_db(collar, survey)
    assert _checks_with(report, "dip_range")[0]["severity"] == "error"


def test_orphan_intervals_flagged():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    assays = _assays([("B", 0.0, 1.0, 0.1)])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    issues = _checks_with(report, "orphan_intervals")
    assert len(issues) == 1
    assert issues[0]["severity"] == "error"
    assert issues[0]["hole_id"] == "B"
    assert issues[0]["table"] == "assay"


def test_negative_lengths_flagged():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    assays = _assays([("A", 5.0, 2.0, 0.1)])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    issues = _checks_with(report, "negative_lengths")
    assert len(issues) == 1
    assert issues[0]["severity"] == "error"


def test_intervals_beyond_max_depth_flagged():
    collar = _collar([("A", 0.0, 0.0, 0.0, 10.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 10.0, 0.0, -90.0)])
    assays = _assays([("A", 0.0, 15.0, 0.1)])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    issues = _checks_with(report, "intervals_beyond_max_depth")
    assert len(issues) == 1
    assert issues[0]["severity"] == "warning"


def test_interval_overlaps_flagged():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    assays = _assays([
        ("A", 0.0, 5.0, 0.1),
        ("A", 3.0, 7.0, 0.2),
    ])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    issues = _checks_with(report, "interval_overlaps")
    assert len(issues) == 1
    assert issues[0]["severity"] == "warning"


def test_interval_gaps_flagged_as_info():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    assays = _assays([
        ("A", 0.0, 1.0, 0.1),
        ("A", 5.0, 6.0, 0.2),
    ])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    issues = _checks_with(report, "interval_gaps")
    assert len(issues) == 1
    assert issues[0]["severity"] == "info"


def test_below_detection_limit_flagged_as_info():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    assays = pd.DataFrame({
        "hole_id": ["A"],
        "from": [0.0],
        "to": [1.0],
        "au_ppm": ["<0.005"],
    })
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    issues = _checks_with(report, "below_detection_limit")
    assert len(issues) == 1
    assert issues[0]["severity"] == "info"


def test_fix_single_station_surveys_uses_max_depth_when_available():
    collar = _collar([("A", 0.0, 0.0, 0.0, 250.0)])
    survey = _survey([("A", 0.0, 45.0, -60.0)])
    fixed = validate.fix_single_station_surveys(survey, collar)
    assert len(fixed) == 2
    assert list(fixed["depth"]) == [0.0, 250.0]
    assert list(fixed["azimuth"]) == [45.0, 45.0]
    assert list(fixed["dip"]) == [-60.0, -60.0]


def test_fix_single_station_surveys_falls_back_when_no_max_depth():
    survey = _survey([("A", 12.0, 45.0, -60.0)])
    fixed = validate.fix_single_station_surveys(survey)
    assert len(fixed) == 2
    assert list(fixed["depth"]) == [12.0, 13.0]


def test_fix_single_station_surveys_leaves_multi_station_holes_alone():
    survey = _survey([
        ("A", 0.0, 0.0, -90.0),
        ("A", 50.0, 0.0, -90.0),
        ("B", 0.0, 0.0, -90.0),
    ])
    fixed = validate.fix_single_station_surveys(survey)
    assert len(fixed) == 4
    assert sorted(fixed[fixed["hole_id"] == "A"]["depth"].tolist()) == [0.0, 50.0]
    assert sorted(fixed[fixed["hole_id"] == "B"]["depth"].tolist()) == [0.0, 1.0]


def test_drop_orphan_intervals_keeps_only_matching_holes():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    assays = _assays([
        ("A", 0.0, 1.0, 0.1),
        ("B", 0.0, 1.0, 0.2),
        ("A", 1.0, 2.0, 0.3),
    ])
    cleaned = validate.drop_orphan_intervals(assays, collar)
    assert len(cleaned) == 2
    assert list(cleaned["hole_id"]) == ["A", "A"]


def test_drop_orphan_intervals_returns_empty_for_empty_collar():
    assays = _assays([("A", 0.0, 1.0, 0.1)])
    cleaned = validate.drop_orphan_intervals(assays, pd.DataFrame(columns=["hole_id"]))
    assert cleaned.empty


def test_swap_inverted_intervals_fixes_typos():
    assays = _assays([
        ("A", 5.0, 2.0, 0.1),  # inverted
        ("A", 2.0, 5.0, 0.2),  # correct
        ("A", 3.0, 3.0, 0.3),  # zero-length, left alone
    ])
    fixed = validate.swap_inverted_intervals(assays)
    assert list(fixed["from"]) == [2.0, 2.0, 3.0]
    assert list(fixed["to"]) == [5.0, 5.0, 3.0]
    assert list(fixed["au_ppm"]) == [0.1, 0.2, 0.3]


def test_swap_inverted_intervals_preserves_other_columns():
    df = pd.DataFrame({
        "hole_id": ["A"],
        "from": [5.0],
        "to": [2.0],
        "comment": ["needs review"],
        "lithology": ["granite"],
    })
    fixed = validate.swap_inverted_intervals(df)
    assert fixed.iloc[0]["from"] == 2.0
    assert fixed.iloc[0]["to"] == 5.0
    assert fixed.iloc[0]["comment"] == "needs review"
    assert fixed.iloc[0]["lithology"] == "granite"


def test_fix_overlaps_snaps_touching_within_tolerance():
    assays = _assays([
        ("A", 0.0, 5.005, 0.1),
        ("A", 5.0, 10.0, 0.2),
    ])
    fixed = validate.fix_overlaps(assays, touching_tol=0.01)
    assert list(fixed["from"]) == [0.0, 5.0]
    assert list(fixed["to"]) == [5.0, 10.0]


def test_fix_overlaps_leaves_overlap_larger_than_tolerance_alone():
    assays = _assays([
        ("A", 0.0, 5.5, 0.1),
        ("A", 5.0, 10.0, 0.2),
    ])
    fixed, conflicts, _ = validate.fix_overlaps(assays, touching_tol=0.01, return_diagnostics=True)
    # Untouched (still overlapping by 0.5 m), and flagged as conflict.
    assert list(fixed["to"]) == [5.5, 10.0]
    assert len(conflicts) == 2


def test_fix_overlaps_drops_exact_duplicates():
    assays = _assays([
        ("A", 0.0, 1.0, 0.1),
        ("A", 0.0, 1.0, 0.1),  # exact duplicate
        ("A", 1.0, 2.0, 0.2),
    ])
    fixed = validate.fix_overlaps(assays)
    assert len(fixed) == 2
    assert list(fixed["from"]) == [0.0, 1.0]


def test_fix_overlaps_keeps_partial_duplicates_as_conflicts():
    # Same (from, to) but different values — not a true duplicate.
    assays = _assays([
        ("A", 0.0, 1.0, 0.1),
        ("A", 0.0, 1.0, 0.7),
    ])
    fixed, conflicts, _ = validate.fix_overlaps(assays, return_diagnostics=True)
    assert len(fixed) == 2
    assert len(conflicts) == 2


def test_fix_overlaps_drops_resampled_superset():
    # 0-10 m coarse interval @ 0.3, fully covered by 1 m fines averaging 0.3
    assays = _assays([("A", 0.0, 10.0, 0.3)]
        + [("A", float(i), float(i + 1), 0.3) for i in range(10)])
    fixed = validate.fix_overlaps(assays, merge_tol=0.05)
    assert len(fixed) == 10
    assert (fixed["to"] - fixed["from"] == 1.0).all()


def test_fix_overlaps_keeps_superset_when_values_disagree():
    # Coarse says 0.3, fines average 0.7 — materially different, not safe.
    assays = _assays([("A", 0.0, 4.0, 0.3)]
        + [("A", float(i), float(i + 1), 0.7) for i in range(4)])
    fixed, conflicts, _ = validate.fix_overlaps(assays, merge_tol=0.05, return_diagnostics=True)
    assert len(fixed) == 5  # nothing dropped
    assert len(conflicts) >= 2  # outer + at least one inner reported


def test_fix_overlaps_keeps_superset_when_coverage_too_low():
    # 0-10 coarse, but only 0-3 has fines (30% coverage) — keep coarse.
    assays = _assays([("A", 0.0, 10.0, 0.3)]
        + [("A", float(i), float(i + 1), 0.3) for i in range(3)])
    fixed = validate.fix_overlaps(assays, coverage_min=0.95)
    assert len(fixed) == 4


def test_fix_overlaps_handles_holes_independently():
    # Hole A has a touching overlap, hole B is clean — A is fixed, B unchanged.
    assays = _assays([
        ("A", 0.0, 5.005, 0.1),
        ("A", 5.0, 10.0, 0.2),
        ("B", 0.0, 5.0, 0.5),
        ("B", 5.0, 10.0, 0.6),
    ])
    fixed = validate.fix_overlaps(assays, touching_tol=0.01)
    a_rows = fixed[fixed["hole_id"] == "A"]
    b_rows = fixed[fixed["hole_id"] == "B"]
    assert list(a_rows["to"]) == [5.0, 10.0]
    assert list(b_rows["to"]) == [5.0, 10.0]


def test_fix_overlaps_diagnostic_report_shape():
    assays = _assays([
        ("A", 0.0, 1.0, 0.1),
        ("A", 0.0, 1.0, 0.1),
    ])
    fixed, conflicts, report = validate.fix_overlaps(assays, return_diagnostics=True)
    assert list(report.columns) == ["hole_id", "kind", "action", "from", "to", "note"]
    assert len(report) == 1
    assert report.iloc[0]["kind"] == "duplicate"
    assert report.iloc[0]["action"] == "dropped"


def test_fix_overlaps_returns_copy_when_empty():
    empty = _assays([])
    fixed = validate.fix_overlaps(empty)
    assert fixed.empty
    assert fixed is not empty


def test_orphan_intervals_fix_recipe_points_at_drop_helper():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    assays = _assays([("B", 0.0, 1.0, 0.1)])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    issues = _checks_with(report, "orphan_intervals")
    assert "drop_orphan_intervals" in issues[0]["fix"]


def test_negative_lengths_fix_recipe_points_at_swap_helper():
    collar = _collar([("A", 0.0, 0.0, 0.0, 100.0)])
    survey = _survey([("A", 0.0, 0.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    assays = _assays([("A", 5.0, 2.0, 0.1)])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    issues = _checks_with(report, "negative_lengths")
    assert "swap_inverted_intervals" in issues[0]["fix"]


def test_normalize_azimuth_wraps_360_to_0():
    survey = _survey([("A", 0.0, 360.0, -90.0), ("A", 100.0, 0.0, -90.0)])
    fixed = validate.normalize_azimuth(survey)
    assert list(fixed["azimuth"]) == [0.0, 0.0]


def test_normalize_azimuth_wraps_negative_and_above_360():
    survey = _survey([
        ("A", 0.0, -30.0, -90.0),
        ("A", 50.0, 450.0, -90.0),
        ("A", 100.0, 180.0, -90.0),
    ])
    fixed = validate.normalize_azimuth(survey)
    assert list(fixed["azimuth"]) == [330.0, 90.0, 180.0]


def test_normalize_azimuth_leaves_nan_untouched():
    survey = pd.DataFrame({"hole_id": ["A"], "depth": [0.0], "azimuth": [float("nan")], "dip": [-90.0]})
    fixed = validate.normalize_azimuth(survey)
    assert pd.isna(fixed["azimuth"].iloc[0])


def test_replace_below_detection_limit_handles_numeric_negative_sentinels():
    df = pd.DataFrame({
        "hole_id": ["A"] * 4,
        "from": [0.0, 1.0, 2.0, 3.0],
        "to": [1.0, 2.0, 3.0, 4.0],
        "au_ppm": [-0.005, 0.012, -0.01, 2.5],
    })
    out = validate.replace_below_detection_limit(df, columns=["au_ppm"])
    assert list(out["au_ppm"]) == [0.0025, 0.012, 0.005, 2.5]


def test_replace_below_detection_limit_strategy_nan_drops_to_nan():
    df = pd.DataFrame({"au_ppm": [-0.005, 0.012, -0.01, 2.5]})
    out = validate.replace_below_detection_limit(df, columns=["au_ppm"], strategy="nan")
    assert pd.isna(out["au_ppm"].iloc[0])
    assert out["au_ppm"].iloc[1] == 0.012
    assert pd.isna(out["au_ppm"].iloc[2])
    assert out["au_ppm"].iloc[3] == 2.5


def test_replace_below_detection_limit_strategy_zero_zeros_negatives():
    df = pd.DataFrame({"au_ppm": [-0.005, 0.012, -0.01, 2.5]})
    out = validate.replace_below_detection_limit(df, columns=["au_ppm"], strategy="zero")
    assert list(out["au_ppm"]) == [0.0, 0.012, 0.0, 2.5]


def test_replace_below_detection_limit_strategy_mdl_uses_full_limit():
    df = pd.DataFrame({"au_ppm": [-0.005, 0.012, -0.01]})
    out = validate.replace_below_detection_limit(df, columns=["au_ppm"], strategy="mdl")
    assert list(out["au_ppm"]) == [0.005, 0.012, 0.01]


def test_replace_below_detection_limit_handles_both_string_and_numeric_in_same_call():
    df = pd.DataFrame({
        "au_ppm": ["<0.005", "0.012", "<0.02"],
        "cu_ppm": [-0.001, 5.0, -0.002],
    })
    out = validate.replace_below_detection_limit(df, columns=["au_ppm", "cu_ppm"])
    assert list(out["au_ppm"]) == [0.0025, 0.012, 0.01]
    assert list(out["cu_ppm"]) == [0.0005, 5.0, 0.001]


def test_replace_below_detection_limit_can_opt_out_of_numeric_negatives():
    # When `numeric_negative_sentinels=False`, negative numerics are real
    # signed measurements and should be left untouched.
    df = pd.DataFrame({"residual": [-1.5, 0.2, -0.4, 0.6]})
    out = validate.replace_below_detection_limit(
        df, columns=["residual"], numeric_negative_sentinels=False
    )
    assert list(out["residual"]) == [-1.5, 0.2, -0.4, 0.6]


def test_replace_below_detection_limit_rejects_unknown_strategy():
    df = pd.DataFrame({"au_ppm": ["<0.005"]})
    try:
        validate.replace_below_detection_limit(df, strategy="bogus")
    except ValueError as exc:
        assert "bogus" in str(exc)
    else:
        raise AssertionError("expected ValueError for unknown strategy")


def test_replace_below_detection_limit_substitutes_half_mdl():
    df = pd.DataFrame({
        "hole_id": ["A", "A", "A"],
        "from": [0.0, 1.0, 2.0],
        "to": [1.0, 2.0, 3.0],
        "au_ppm": ["<0.005", "0.012", "<0.02"],
    })
    out = validate.replace_below_detection_limit(df, columns=["au_ppm"])
    assert list(out["au_ppm"]) == [0.0025, 0.012, 0.01]


def test_replace_below_detection_limit_respects_custom_factor():
    df = pd.DataFrame({"au_ppm": ["<0.01"]})
    out = validate.replace_below_detection_limit(df, columns=["au_ppm"], sentinel_factor=1.0)
    assert list(out["au_ppm"]) == [0.01]


def test_validate_never_raises_on_string_numeric_columns():
    collar = pd.DataFrame({
        "hole_id": ["A"],
        "easting": [0.0],
        "northing": [0.0],
        "elevation": [0.0],
        "max_depth": ["one hundred"],
    })
    survey = pd.DataFrame({
        "hole_id": ["A", "A"],
        "depth": ["0", "junk"],
        "azimuth": ["zero", "400"],
        "dip": ["downhole", -85],
    })
    assays = pd.DataFrame({
        "hole_id": ["A", "A"],
        "from": ["0", "five"],
        "to": ["one", "3"],
        "au_ppm": [0.1, 0.2],
    })
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    assert isinstance(report, dict)
    assert "summary" in report
    assert "issues" in report
    flagged_checks = {issue["check"] for issue in report["issues"]}
    assert "azimuth_range" in flagged_checks


def test_summary_counts_match_issue_severities():
    collar = _collar([
        ("A", 0.0, 0.0, 0.0, 100.0),
        ("A", 0.0, 0.0, 0.0, 100.0),
    ])
    survey = _survey([("A", 0.0, 400.0, -90.0)])
    assays = _assays([("Z", 5.0, 2.0, 0.1)])
    report = validate.validate_drillhole_db(collar, survey, {"assay": assays})
    counts = report["summary"]
    assert counts["error"] >= 3
    assert counts["warning"] >= 1
    assert counts["error"] + counts["warning"] + counts["info"] == len(report["issues"])


# Cases shared with javascript/packages/baselode/tests/validateDrillholeDb.test.js.
SHARED_CASES = json.loads((pathlib.Path(__file__).parent / "data" / "drill_validation_cases.json").read_text())["cases"]


def _issue_key(issue):
    row = -1 if issue["row_index"] is None else issue["row_index"]
    return (issue["check"], issue["table"] or "", str(issue["hole_id"]), row, issue["severity"])


@pytest.mark.parametrize("case", SHARED_CASES, ids=[case["name"] for case in SHARED_CASES])
def test_shared_validation_case(case):
    tables = {name: pd.DataFrame(rows) for name, rows in case.get("interval_tables", {}).items()} or None
    report = validate.validate_drillhole_db(
        pd.DataFrame(case["collar"]), pd.DataFrame(case["survey"]), tables, **case.get("options", {})
    )
    issues = sorted(
        (
            {
                "check": issue["check"],
                "severity": issue["severity"],
                "hole_id": None if issue["hole_id"] is None else str(issue["hole_id"]),
                "table": issue["table"],
                "row_index": None if issue["row_index"] is None else int(issue["row_index"]),
            }
            for issue in report["issues"]
        ),
        key=_issue_key,
    )
    assert issues == case["expected_issues"]
    assert {key: int(count) for key, count in report["summary"].items()} == case["expected_summary"]

