# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Darkmine Pty Ltd

"""Tests for baselode.datamodel.schemas + parity of the committed JSON.

Two layers:

1. Unit tests on the generator (`to_json_schema`, `to_json_schema_all`):
   shape, primary keys, foreign keys, required fields, units, nullability.

2. Reproducibility / parity:
   - `python -m baselode.datamodel.regen_schemas` must produce the
     same bytes that are committed at `test/data/baselode_schemas.json`.
   - The JS-bundled copy at
     `javascript/packages/baselode/src/data/baselode_schemas.json`
     must match the Python copy byte-for-byte.

   These together mean a developer who touches a `BASELODE_DATA_MODEL_*`
   dict (or any of the metadata tables) must rerun the regen script
   before merging — otherwise CI fails loudly.
"""

import json
from pathlib import Path

import pandas as pd
import pytest

import baselode.datamodel.regen_schemas
import baselode.drill.columns
import baselode.drill.data

from baselode.datamodel.schemas import (
    ALL_MODELS,
    to_json_schema,
    to_json_schema_all,
)
from baselode.datamodel import (
    BASELODE_DATA_MODEL_DRILL_COLLAR,
    BASELODE_DATA_MODEL_DRILL_SURVEY,
    BASELODE_DATA_MODEL_SURFACE_SAMPLE,
)
from baselode.datamodel.regen_schemas import (
    PY_OUT_PATH,
    JS_OUT_PATH,
    _find_repo_root,
    render,
)


REPO_ROOT = Path(__file__).resolve().parents[1]


class TestGenerator:
    def test_combined_doc_lists_every_table(self):
        doc = to_json_schema_all()
        assert set(doc["schemas"].keys()) == {name for name, _, _ in ALL_MODELS}
        # Order preserved.
        assert list(doc["schemas"].keys()) == [name for name, _, _ in ALL_MODELS]

    def test_draft_2020_12(self):
        doc = to_json_schema_all()
        assert doc["$schema"] == "https://json-schema.org/draft/2020-12/schema"
        for schema in doc["schemas"].values():
            assert schema["$schema"] == "https://json-schema.org/draft/2020-12/schema"
            assert schema["type"] == "object"

    def test_drill_collar_required_and_primary_key(self):
        schema = to_json_schema("drill_collar", BASELODE_DATA_MODEL_DRILL_COLLAR)
        assert schema["required"] == ["hole_id"]
        assert schema["primaryKey"] == ["hole_id"]
        # hole_id is required → type is a plain string, not [string, null].
        assert schema["properties"]["hole_id"]["type"] == "string"
        # latitude is optional → nullable.
        assert schema["properties"]["latitude"]["type"] == ["number", "null"]

    def test_drill_survey_foreign_key_to_collar(self):
        schema = to_json_schema("drill_survey", BASELODE_DATA_MODEL_DRILL_SURVEY)
        assert schema["properties"]["hole_id"]["foreignKey"] == {
            "table": "drill_collar", "column": "hole_id"
        }
        # Composite PK includes depth.
        assert schema["primaryKey"] == ["hole_id", "depth"]

    def test_units_propagate(self):
        doc = to_json_schema_all()
        collar = doc["schemas"]["drill_collar"]["properties"]
        survey = doc["schemas"]["drill_survey"]["properties"]
        assert collar["latitude"]["unit"] == "deg"
        assert collar["elevation"]["unit"] == "m"
        assert survey["azimuth"]["unit"] == "deg"
        assert survey["dip"]["unit"] == "deg"
        assert survey["depth"]["unit"] == "m"

    def test_surface_sample_has_no_foreign_key(self):
        schema = to_json_schema("surface_sample", BASELODE_DATA_MODEL_SURFACE_SAMPLE)
        for col, prop in schema["properties"].items():
            assert "foreignKey" not in prop, f"{col} should not have a foreign key"

    def test_unknown_field_gets_typed_but_no_description(self):
        # An ad-hoc dict that uses field names not in _FIELD_METADATA
        # should still produce a valid schema; description / unit just
        # don't appear.  This exercises the "no metadata entry" path.
        custom_model = {"my_custom_col": float}
        schema = to_json_schema("custom_table", custom_model)
        prop = schema["properties"]["my_custom_col"]
        # Not required → nullable number.
        assert prop["type"] == ["number", "null"]
        assert "description" not in prop
        assert "unit" not in prop


class TestRegenerationParity:
    def test_committed_python_copy_matches_current_output(self):
        actual = render()
        committed = PY_OUT_PATH.read_text(encoding="utf-8")
        assert committed == actual, (
            "test/data/baselode_schemas.json is out of date.  "
            "Run `python -m baselode.datamodel.regen_schemas` and commit the result."
        )

    def test_js_copy_matches_python_copy(self):
        py = PY_OUT_PATH.read_text(encoding="utf-8")
        js = JS_OUT_PATH.read_text(encoding="utf-8")
        assert py == js, (
            "JavaScript-bundled baselode_schemas.json is out of sync "
            "with the Python copy.  Run "
            "`python -m baselode.datamodel.regen_schemas` to refresh both."
        )

    def test_committed_file_is_valid_json(self):
        # Round-trip parse — catches manual edits that corrupt the JSON.
        doc = json.loads(PY_OUT_PATH.read_text(encoding="utf-8"))
        assert doc["title"] == "baselode data model"
        assert "schemas" in doc


class TestRepoRootDiscovery:
    def test_finds_the_real_root_from_inside_the_repo(self):
        # Resolved at import time — confirm the canonical paths land
        # inside the repo and not in site-packages or similar.
        assert PY_OUT_PATH.is_relative_to(REPO_ROOT)
        assert JS_OUT_PATH.is_relative_to(REPO_ROOT)

    def test_raises_clear_error_outside_a_source_checkout(self, tmp_path):
        # Simulate the installed-wheel case: tmp_path has none of the
        # baselode-specific markers, so walking up from it should
        # never find a repo root.
        with pytest.raises(RuntimeError, match="source checkout"):
            _find_repo_root(tmp_path)


class TestColumnContract:
    """The ``columns`` section the JS package reads its column metadata from."""

    def test_contract_mirrors_python_column_metadata(self):
        columns = json.loads(baselode.datamodel.regen_schemas.render())["columns"]
        assert columns["column_map"] == baselode.drill.data.DEFAULT_COLUMN_MAP
        assert columns["hidden_columns"] == sorted(baselode.drill.columns.HIDDEN_COLUMNS)
        assert columns["comment_column_names"] == sorted(baselode.drill.columns.COMMENT_COLUMN_NAMES)
        assert columns["chart_options"] == baselode.drill.columns.CHART_OPTIONS

    def test_geology_text_maps_to_comments(self):
        df = baselode.drill.data.standardize_columns(pd.DataFrame({
            "HoleID": ["A"], "Geology_Description": ["fresh basalt"], "STR": [45], "Dec": [1.5],
        }))
        assert list(df.columns) == ["hole_id", "comments", "strike", "declination"]
        assert "geology_description" not in baselode.drill.data.DEFAULT_COLUMN_MAP

    def test_first_populated_alias_wins(self):
        df = baselode.drill.data.standardize_columns(pd.DataFrame({
            "Description": ["Joint", None], "StructComment": [None, "Vein"],
        }))
        assert df["comments"].tolist() == ["Joint", "Vein"]

    def test_long_geology_pivots_explicit_values_over_descriptions(self):
        long = pd.DataFrame({
            "hole_id": ["A", "A"], "from": [0.0, 0.0], "to": [10.0, 10.0],
            "geology_code": ["lith1", "weath"], "geology_value": ["BIF", "OX"],
            "description": ["banded iron", "banded iron"],
        })
        wide = baselode.drill.data.load_geology(long, flat=False, keep_all=True)
        assert len(wide) == 1
        assert wide["lith1"].tolist() == ["BIF"]
        assert wide["weath"].tolist() == ["OX"]

    def test_blank_alias_does_not_hide_a_populated_one(self):
        df = baselode.drill.data.standardize_columns(pd.DataFrame({
            "Description": ["", "", None], "StructComment": ["Vein", "", None], "Dip": [10, 20, 30],
        }))
        assert df["comments"].tolist()[:2] == ["Vein", ""]
        assert pd.isna(df["comments"].iloc[2])
        assert df["dip"].tolist() == [10, 20, 30]

    def test_long_geology_keeps_comments_out_of_the_interval_keys(self):
        long = pd.DataFrame({
            "hole_id": ["A", "A", "A", "A"], "from": [0.0, 0.0, 10.0, 10.0], "to": [10.0, 10.0, 20.0, 20.0],
            "geology_code": ["lith1", "weath", "lith1", "weath"], "geology_value": ["BIF", "OX", "GRN", "FR"],
            "description": ["banded iron", None, "granite", "fresh granite"],
        })
        wide = baselode.drill.data.load_geology(long, flat=False, keep_all=True)
        assert wide["lith1"].tolist() == ["BIF", "GRN"]
        assert wide["weath"].tolist() == ["OX", "FR"]
        assert wide["comments"].tolist() == ["banded iron", "granite"]

    def test_geology_model_keeps_comments(self):
        geology = pd.DataFrame({
            "HoleID": ["A"], "From": [0.0], "To": [10.0], "Lith1": ["FG"], "GeologyComment": ["Fresh granite"],
        })
        out = baselode.drill.data.load_geology(geology, keep_all=False)
        assert out["comments"].tolist() == ["Fresh granite"]

    def test_coalescing_keeps_each_alias_value_and_type(self):
        df = baselode.drill.data.standardize_columns(pd.DataFrame({
            "HoleID": pd.array([None, 7], dtype="Int64"), "hole_id": ["001", None],
            "Lith1": pd.Categorical([None, "GRA"]), "lithology": pd.Categorical(["BIF", "XX"]),
        }))
        assert df["hole_id"].tolist() == ["001", 7]
        assert df["geology_code"].tolist() == ["BIF", "GRA"]

    def test_long_geology_merges_a_comments_attribute_with_free_text(self):
        long = pd.DataFrame({
            "hole_id": ["A", "A", "A", "A"], "from": [0.0, 0.0, 10.0, 10.0], "to": [10.0, 10.0, 20.0, 20.0],
            "geology_code": ["lith1", "comments", "lith1", "lith1"], "value": ["BIF", "logged comment", "GRN", "GRN"],
            "description": ["free text", "free text", "granite", None],
        })
        wide = baselode.drill.data.load_geology(long, flat=False, keep_all=False)
        assert "comments" in wide.columns
        assert wide["comments"].tolist() == ["logged comment", "granite"]

    def test_earlier_alias_wins_and_blank_text_is_missing(self):
        df = baselode.drill.data.standardize_columns(pd.DataFrame({
            "description": ["Band", "   "], "geology_description": ["FG", None], "GeologyComment": [None, "Fresh granite"],
        }))
        assert df["comments"].tolist() == ["FG", "Fresh granite"]

    def test_user_mapping_outranks_default_aliases(self):
        df = baselode.drill.data.standardize_columns(
            pd.DataFrame({"comment": ["default"], "Notes": ["mine"]}), source_column_map={"notes": "comments"},
        )
        assert df["comments"].tolist() == ["mine"]

    def test_long_geology_keeps_legacy_values_over_descriptions(self):
        long = pd.DataFrame({
            "hole_id": ["A", "A"], "from": [0.0, 0.0], "to": [10.0, 10.0], "geology_code": ["lith1", "weath"],
            "description": ["Band", "Band"], "geology_description": ["FG", "OX"],
        })
        wide = baselode.drill.data.load_geology(long, flat=False, keep_all=True)
        assert wide["lith1"].tolist() == ["FG"]
        assert wide["weath"].tolist() == ["OX"]

    def test_long_geology_keeps_a_source_column_named_like_a_merge_suffix(self):
        long = pd.DataFrame({
            "hole_id": ["A", "A"], "from": [0.0, 0.0], "to": [10.0, 10.0], "geology_code": ["lith1", "weath"],
            "value": ["BIF", "OX"], "description": ["banded", "banded"], "comments__text": ["keep", "keep"],
            "__baselode_text_comments": ["also keep", "also keep"],
        })
        wide = baselode.drill.data.load_geology(long, flat=False, keep_all=True)
        assert wide["comments__text"].tolist() == ["keep"]
        assert wide["__baselode_text_comments"].tolist() == ["also keep"]
        assert wide["comments"].tolist() == ["banded"]

    def test_alias_ranks_match_javascript(self):
        standardize = baselode.drill.data.standardize_columns
        assert standardize(pd.DataFrame({"Hole ID": ["A"], "HoleID": ["B"]}))["hole_id"].tolist() == ["B"]
        mapped = standardize(pd.DataFrame({"hole_type": ["RC"], "Kind": ["DD"]}), source_column_map={"Kind": "hole_type"})
        assert mapped["hole_type"].tolist() == ["DD"]
        assert standardize(pd.DataFrame({"company_id": ["X"], "companyid": ["Y"]}))["project_id"].tolist() == ["Y"]

    def test_long_geology_keeps_description_out_of_attribute_values(self):
        frame = pd.DataFrame({
            "hole_id": ["A", "A"], "from": [0.0, 0.0], "to": [1.0, 1.0],
            "geology_code": ["lith", "weath"],
            "geology_description": ["FG", None],
            "description": ["Band", "Band"],
        })
        out = baselode.drill.data.load_geology(frame, flat=False)
        row = out.iloc[0]
        assert row["lith"] == "FG"
        assert pd.isna(row.get("weath"))  # no weathering value, as on main
        assert row["comments"] == "Band"

    def test_explicit_mapping_ranked_by_source_spelling(self):
        frame = pd.DataFrame({"hole_id": ["A"], "Hole ID": ["B"]})
        out = baselode.drill.data.standardize_columns(frame, source_column_map={"Hole ID": "hole_id"})
        assert out["hole_id"].tolist() == ["B"]

    def test_wide_table_with_one_collision_stays_fast(self):
        import time
        frame = pd.DataFrame([[1] * 4000 + ["A", None]], columns=[f"c{i}" for i in range(4000)] + ["hole_id", "HoleID"])
        start = time.perf_counter()
        out = baselode.drill.data.standardize_columns(frame)
        assert time.perf_counter() - start < 1.0
        assert out["hole_id"].tolist() == ["A"]

