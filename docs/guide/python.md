# Python Guide

The `baselode` Python package provides domain-aware data loaders, desurveying algorithms, and Plotly-based visualisation helpers for drillhole and spatial datasets.

**Requires:** Python 3.10+

```bash
pip install baselode
```

---

## Data Model

All loaders normalise source data to the **Baselode Open Data Model** — a consistent set of column names that every downstream function can rely on.

### Core field names

| Field | Constant | Description |
|---|---|---|
| `hole_id` | `HOLE_ID` | Unique drillhole identifier |
| `latitude` | `LATITUDE` | Collar latitude (WGS 84, decimal degrees) |
| `longitude` | `LONGITUDE` | Collar longitude (WGS 84, decimal degrees) |
| `elevation` | `ELEVATION` | Collar elevation (metres ASL) |
| `easting` | `EASTING` | Projected easting (metres) |
| `northing` | `NORTHING` | Projected northing (metres) |
| `crs` | `CRS` | Coordinate reference system (EPSG code or proj string) |
| `depth` | `DEPTH` | Measured depth along the hole |
| `azimuth` | `AZIMUTH` | Azimuth (degrees from north) |
| `dip` | `DIP` | Dip (degrees; negative = downward) |
| `from` | `FROM` | Start depth of an interval |
| `to` | `TO` | End depth of an interval |
| `mid` | `MID` | Mid-depth of an interval |
| `alpha` | `ALPHA` | Alpha angle for structural measurements |
| `beta` | `BETA` | Beta angle for structural measurements |
| `extra` | `EXTRA` | Per-row dict of source-specific fields outside the canonical schema |

Constants are importable from `baselode.datamodel`:

```python
from baselode.datamodel import HOLE_ID, LATITUDE, LONGITUDE, ELEVATION, DEPTH, EXTRA
```

### The `extra` column

Every baselode-model DataFrame is extensible via a single `extra` column whose value is a Python `dict` per row. It holds anything the source provided that doesn't map to the canonical schema (e.g. GSWA's `max_depth`, `hole_type`, `anumber`; or per-analyte assay values; or company-specific metadata).

This keeps the top-level columns predictable for plotting / desurveying / intercept work while preserving everything the upstream system gave you.

Use the `bundle_extras` helper to fold non-canonical columns into the dict for any wide DataFrame:

```python
import baselode.drill.data

slim = baselode.drill.data.bundle_extras(
    wide_df,
    baselode.drill.data.BASELODE_DATA_MODEL_DRILL_COLLAR.keys(),
    reserved={"geometry"},   # preserve GeoDataFrame geometry alongside canonical columns
)
# slim has the canonical columns at top level + an 'extra' dict per row.
```

Reading a value back out:

```python
slim["max_depth"] = slim["extra"].apply(lambda d: d.get("max_depth"))
```

Notes:
- `None` and `NaN` values are skipped — the per-row dict only contains values that are actually present.
- Bundling is idempotent. If the input already has an `extra` column, new extras are merged with the existing dict (existing values win on conflict).

To promote selected long-form attribute records to named columns and keep the remainder in JSON, see [Attribute promotion](/guide/attribute-expansion).

### Column mapping

Loaders apply a default column-mapping table to handle common naming variations (`HoleID`, `Hole_Id`, `holeid`, etc.).  You can override or extend this with a `source_column_map` dict:

```python
collars = drill.load_collars(
    "collars.csv",
    source_column_map={"Company_Hole": "hole_id", "RL": "elevation"}
)
```

---

## Data Loading

All loaders live in `baselode.drill.data`.

```python
import baselode.drill.data as drill
```

### load_collars

Load drillhole collar data from a CSV, Parquet, SQL table, or an existing DataFrame.

```python
collars = drill.load_collars("collars.csv")
# Returns a geopandas.GeoDataFrame with geometry from lat/lon or easting/northing
```

**Parameters**

| Parameter | Type | Description |
|---|---|---|
| `source` | path / DataFrame | CSV path, Parquet path, or DataFrame |
| `crs` | str, optional | Override the coordinate reference system |
| `source_column_map` | dict, optional | Custom column name overrides |
| `keep_all` | bool | Keep all source columns (default `True`) |

### load_surveys

Load survey (directional) data.

```python
surveys = drill.load_surveys("surveys.csv")
# Returns a pandas.DataFrame sorted by hole_id, depth
```

**Required columns after mapping:** `hole_id`, `depth`, `azimuth`, `dip`

### load_assays

Load assay interval data.

```python
assays = drill.load_assays("assays.csv")
# Returns a pandas.DataFrame with a computed `mid` column
```

**Required columns after mapping:** `hole_id`, `from`, `to`

### load_structures

Load structural point measurement data (alpha/beta measurements).

```python
structures = drill.load_structures("structures.csv")
# Returns a pandas.DataFrame sorted by hole_id, depth
```

### load_geotechnical

Load geotechnical interval data (RQD, fracture count, weathering, etc.).

```python
geotechnical = drill.load_geotechnical("geotech.csv")
```

### load_unified_dataset

Load and merge assay and structural data into a single DataFrame.  This is the recommended entry point for the 2D strip-log view.

```python
combined = drill.load_unified_dataset("assays.csv", "structures.csv")
# Returns a combined DataFrame with a unified `depth` column and `_source` tag
```

### assemble_dataset

Combine pre-loaded DataFrames into a single dataset dictionary.

```python
dataset = drill.assemble_dataset(
    collars=collars,
    surveys=surveys,
    assays=assays,
    structures=structures,
    geotechnical=geotechnical
)
# Returns dict with keys: collars, surveys, assays, structures, geotechnical, metadata
```

### load_table

Low-level loader with full format support.

```python
df = drill.load_table("data.csv", kind="csv")                           # CSV
df = drill.load_table("data.parquet", kind="parquet")                   # Parquet
df = drill.load_table(None, kind="sql", connection=conn, query="SELECT …")  # SQL
```

---

## Desurveying

Desurveying converts depth-based survey tables into 3D spatial coordinates.  All methods are available in `baselode.drill.desurvey`.

```python
import baselode.drill.desurvey as desurvey
```

### Supported methods

| Method | Description |
|---|---|
| `minimum_curvature` | Industry-standard method — most accurate (default) |
| `tangential` | Simple first-order method |
| `balanced_tangential` | Average of start/end orientations per segment |
| `midpoint_tangential` | Vulcan-style "Tangent" — each station is the midpoint of its straight segment, so orientation changes halfway between stations.  Use for like-for-like comparisons against Vulcan |

Every trace starts at the collar (`md = 0`).  When a hole's first survey station sits below the collar, that station's orientation is extended straight up to `md = 0` — the convention Vulcan and Surpac use — so a hole with a single station at 135 m yields a full 135 m trace rather than a single point.

### Desurveying holes

Each method has its own function: `minimum_curvature_desurvey`,
`tangential_desurvey`, `balanced_tangential_desurvey` and
`midpoint_tangential_desurvey`.

```python
traces = desurvey.minimum_curvature_desurvey(
    collars,
    surveys,
    step=1.0,                       # output step size in metres
)
# Returns a pandas.DataFrame with columns: hole_id, md, easting, northing, elevation, azimuth, dip
```

`elevation` is true RL (height above the collar's reference datum, positive going up) — a vertical hole from a 0 m collar lands at –100 m at 100 m depth.  This matches OMF / Leapfrog / Surpac and any standard +Z-up 3D scene.  To recover TVD (positive going down), use `collar.elevation - trace.elevation`.

### Joining assay positions to traces

```python
from baselode.drill.data import join_assays_to_traces

joined = join_assays_to_traces(assays, traces)
# Merges 3D coordinates onto the assay DataFrame using hole_id
```

### Interpolating the trace at arbitrary depths

```python
import baselode.drill.desurvey as desurvey

# (hole_id, depth) → (easting, northing, elevation, azimuth, dip)
positions = desurvey.interpolate_trajectory(
    traces,
    {"DH001": [47.3, 52.1], "DH002": [10.0, 20.0]},
)
```

Linear interpolation per coordinate.  `depths` accepts a scalar (broadcast to every hole in traces), a list (also broadcast), a per-hole dict, or a DataFrame with `hole_id` + `depth` columns.  Out-of-range depths and unknown holes produce `NaN` rows.

---

## DrillholeSet — the composition root {#drillholeset-the-composition-root}

`DrillholeSet` bundles the collar + survey table plus N named interval tables into one object, so you can call `db.validate()` / `db.desurvey()` / `db.composite(...)` / `db.to_omf(...)` instead of threading three separate DataFrames through every function.  No new algorithmic logic — every method delegates to the existing function-based API.

```python
from baselode.drill import DrillholeSet
import baselode.drill.data as drill

collar = drill.load_collars("collars.csv")
survey = drill.load_surveys("surveys.csv")
assays = drill.load_assays("assays.csv")
litho  = drill.load_geology("litho.csv")

db = (
    DrillholeSet(collar, survey, crs="EPSG:32750", project="goldfields-2026")
    .add_table("assay", assays)
    .add_table("geology", litho, kind="litho")
)

report  = db.validate()
traces  = db.desurvey(step=1.0)          # cached on the object
db.to_omf("project.omf",
          value_cols={"assay": ["au_ppm", "cu_pct"]})
```

The original function-based API stays — `validate.validate_drillhole_db(collar, survey, intervals)` and friends keep working unchanged.  `DrillholeSet` is a thin convenience layer on top.

### Why bother

- **Discoverability:** `db.<TAB>` shows the whole drilling API instead of having to know which module to import.
- **Metadata travels with the tables:** `crs`, `project`, datasource — no side-channel variables.
- **Derived state is cached:** `db.desurvey()` runs once, then `db.to_omf()` reuses the trace.
- **Familiar shape:** mirrors PyGSLIB's `Drillhole(collar, survey)` + `addtable(...)`.

---

## Database Validation

`validate_drillhole_db` runs every QA check in one pass and returns a structured report — never raises.  Each issue carries a check name, severity, the affected hole/table/row, a human-readable message, and (where possible) a fix recipe.

```python
import baselode.drill.validate as validate

report = validate.validate_drillhole_db(
    collar,
    survey,
    interval_tables={"assay": assays, "geology": litho},
)

# report["summary"]: {"error": N, "warning": M, "info": K}
errors = [issue for issue in report["issues"] if issue["severity"] == "error"]
```

### What it checks

| Check | Severity | Drives |
|---|---|---|
| `duplicate_hole_ids` | error | Collar table integrity |
| `survey_null_orientation` | error | Survey row with a null / non-numeric depth, azimuth or dip — desurvey silently ignores it.  Fix recipe is `drop_unusable_survey_rows` |
| `survey_no_usable_stations` | warning | Hole with no usable survey row (or no survey rows at all) — it silently drops out of the desurvey.  Fix recipe is `synthesise_collar_station` |
| `single_station_surveys` | warning | Desurvey reliability — counts usable rows only; fix recipe is `fix_single_station_surveys` |
| `azimuth_range`, `dip_range` | error | Survey angle sanity |
| `orphan_intervals` | error | Interval `hole_id` must exist in collar |
| `negative_lengths` | error | `to <= from` |
| `intervals_beyond_max_depth` | warning | Interval `to` exceeds collar `max_depth` |
| `interval_gaps` | info | Consumes `intervals.detect_gaps` |
| `interval_overlaps` | warning | Consumes `intervals.detect_overlaps`; reports pairwise row indices |
| `below_detection_limit` | info | Detects `<NUMBER` sentinels in object columns |

### Fix helpers

```python
# Drop survey rows desurvey can't use (null / non-numeric depth, azimuth, dip)
survey_usable = validate.drop_unusable_survey_rows(survey)

# Build a collar station for holes left with no usable survey, oriented from
# the collar's azimuth / dip columns (vertical fallback, counted in the report)
survey_rebuilt, report = validate.synthesise_collar_station(
    survey_usable, collar, return_diagnostics=True,
)

# Synthesize a second station for single-station holes so desurvey can run
survey_fixed = validate.fix_single_station_surveys(survey_rebuilt, collar)

# Wrap azimuths into [0, 360); converts 360 to 0, normalizes negatives
survey_wrapped = validate.normalize_azimuth(survey)

# Drop interval rows whose hole_id is not in collar
assays_matched = validate.drop_orphan_intervals(assays, collar)

# Swap from/to where they're inverted (fixes the common data-entry typo)
assays_swapped = validate.swap_inverted_intervals(assays)

# Auto-resolve safe interval overlaps (touching / duplicate / resampled
# superset) and surface only the genuine value-conflicts for review.
assays_clean, conflicts, report = validate.fix_overlaps(
    assays, return_diagnostics=True,
)

# Two sampling campaigns interleaved over the same depths?  Rank them and
# the lower-ranked rows are dropped wherever they overlap a higher-ranked one.
assays_clean = validate.fix_overlaps(
    assays, precedence_col="project_id", precedence=["campaign_0.5m", "campaign_1m"],
)

# Substitute below-detection sentinels with half-MDL — handles both
# `"<X"` strings AND numeric negatives (V < 0 → BDL at MDL = abs(V)).
# `strategy` ∈ {"half-mdl" (default), "mdl", "zero", "nan"}.
assays_bdl = validate.replace_below_detection_limit(
    assays, columns=["au_ppm", "cu_pct"], strategy="half-mdl",
)
```

All helpers are pure — they return new DataFrames and leave the source unchanged.

To treat `azimuth = 360` as valid without normalizing first, pass `allow_full_circle=True` to `validate_drillhole_db`:

```python
report = validate.validate_drillhole_db(collar, survey, allow_full_circle=True)
```

---

## OMF interop (Open Mining Format)

`baselode.drill.omf` round-trips drilling tables through Open Mining Format v1, the MIT-licensed mining interchange format read/written by Leapfrog, 3DEXPERIENCE, Deswik and Micromine.

Install the optional extra:

```bash
pip install baselode[omf]
```

```python
import baselode.drill.omf as omf_io
import baselode.drill.data as drill
import baselode.drill.desurvey as desurvey

collars = drill.load_collars("collars.csv")
surveys = drill.load_surveys("surveys.csv")
assays  = drill.load_assays("assays.csv")
traces  = desurvey.minimum_curvature_desurvey(collars, surveys, step=1.0)

collar_element = omf_io.collars_to_omf_points(collars, attribute_cols=["max_depth"])
trace_element  = omf_io.traces_to_omf_lines(traces)
assay_element  = omf_io.intervals_to_omf_lines(
    assays, traces, name="assay", value_cols=["au_ppm", "lithology"],
)

omf_io.write_omf(
    [collar_element, trace_element, assay_element],
    "project.omf",
    name="my-project", author="agent", description="example",
)
```

The output is a single `.omf` file that opens directly in any OMF-compatible viewer.  Read it back with `omf_io.read_omf(path)` (returns an `omf.Project`).

### Design notes

- Each call returns one OMF element, not a per-hole element — segments carry a `hole_id` attribute so downstream tools can still select per hole without a 4 000-element project.
- For interval lines, endpoints are interpolated from the trace at the interval's `from` / `to` depths.  Rows whose hole isn't in the trace are skipped silently.
- Collar positions need projected `easting`/`northing` columns — for collars carrying only lat/lon, project them to your local CRS first (e.g. via `baselode.extent.Extent.to_crs`) or derive collar positions from the first sample of each trace.
- JavaScript OMF support is deferred — consume read-side via Python until a JS need lands.

---

## Interval Algebra

`baselode.drill.intervals` provides pure from-to interval primitives that the higher-level compositing, validation, and DB-container modules build on.  Every function operates on a pandas `DataFrame` keyed by `hole_id`, `from`, `to` (the canonical columns from `baselode.datamodel`).

```python
import baselode.drill.intervals as intervals
```

### QC checks: gaps and overlaps

`detect_gaps` and `detect_overlaps` return structured rows you can join back to the source for review, rather than raising exceptions:

```python
gaps     = intervals.detect_gaps(assays, min_gap=0.5)
overlaps = intervals.detect_overlaps(assays)
# gaps:     hole_id | from | to | length
# overlaps: hole_id | from | to | length | first_index | second_index
```

`first_index` / `second_index` are *positional* indices into the input — safe to use with `.iloc` even when the DataFrame has a non-default pandas index.

### Splitting at boundaries

`split_at` introduces new boundaries at given depths (e.g. lithology contacts) and replaces each straddling row with sub-intervals that inherit all other columns:

```python
litho_contacts = {"DH001": [12.5, 47.0]}
assays_split = intervals.split_at(assays, litho_contacts)
```

`depths` also accepts a `DataFrame` with `hole_id` and `depth` columns, a single float, or a list applied to every hole.

### Clipping to a depth window

```python
top_200m = intervals.clip(assays, from_depth=0.0, to_depth=200.0)
```

Intervals entirely outside the window are dropped; straddling intervals are pulled to the boundary.  All other columns are preserved.

### Merging interval tables onto a common support

`merge_tables` left-joins multiple interval tables onto a common from-to support via boundary intersection.  The first table anchors the support; each output row carries one value per source, looked up at the sub-interval midpoint:

```python
merged = intervals.merge_tables({"assay": assays, "litho": geology})
# columns: hole_id, from, to, assay_<col>, ..., litho_<col>, ...
```

This is the more general form of `composite.merge_numeric_categorical`, which requires inputs to already share the same from/to support.

### Per-row helpers

```python
assays["length"]   = intervals.interval_length(assays)
assays["mid"]      = intervals.from_to_midpoints(assays)
```

---

## Compositing

Length-weighted compositing of downhole intervals.  `baselode.drill.composite` ships three modes:

| Mode | When to use |
|---|---|
| **Soft** (default) | Fixed-length bins extending across each hole.  Bins may cross geological contacts; values are length-weighted across whatever overlaps each bin.  Matches the dhcomp / Leapfrog default. |
| **Hard-boundary** | Bins reset at every change in a coded domain column (lithology, regolith, alteration).  No composite straddles a contact. |
| **True-thickness** | Bins are equal *true thickness* perpendicular to a reference plane, computed via interpolated midpoint orientation.  This is "economic compositing" — what you want for resource estimation across a known orebody plane. |

### Soft mode — the default

```python
from baselode.drill.composite import composite_intervals

composites = composite_intervals(assays, value_col="au_ppm", length=2.0)
# columns: hole_id, from, to, au_ppm
```

`method="sum"` returns total contribution (`value × overlap`) per bin instead of the length-weighted average.

### Hard-boundary by domain

Composite within each contiguous run of a coded boundary column — no composite spans a contact.

```python
composites = composite_intervals(
    assays_with_litho,
    value_col="au_ppm",
    length=2.0,
    mode="hard",
    boundary_col="lithology",
    residual="distribute",  # or "discard" / "add_to_previous"
)
# columns: hole_id, from, to, au_ppm, lithology
```

Three `residual` rules control what happens when a domain length isn't an exact multiple of `length`:

- `"discard"` (default) — drop the sub-length tail.
- `"add_to_previous"` — extend the previous composite to the domain end.
- `"distribute"` — choose `round(D / length)` equal-length bins covering the whole domain (slightly compressed or stretched bin length).

Non-abutting same-domain intervals are treated as separate runs — an unsampled gap breaks the run, matching how downhole-compositing tools handle interval breaks.

### True-thickness compositing

Composite in true-thickness space relative to a reference plane.  Needs a desurveyed trace because the midpoint orientation of each interval is what converts downhole length → true thickness.

```python
from baselode.drill.composite import composite_true_thickness
from baselode.drill.desurvey import minimum_curvature_desurvey

traces = minimum_curvature_desurvey(collars, surveys, step=1.0)

composites = composite_true_thickness(
    assays, traces,
    value_col="au_ppm",
    ref_dip=60.0,           # plane dipping 60° below horizontal
    ref_dip_azimuth=270.0,  # downdip points west
    length=1.0,             # 1 m of TRUE thickness per composite
)
# columns: hole_id, from, to, au_ppm, length_md, length_true
```

Each composite represents the same vertical (or near-vertical) slice across the orebody regardless of how steeply the hole was drilled through it.  A hole drilled parallel to the plane (`|T · N| ≈ 0`) produces no composites — no economic thickness is being captured.

True-thickness compositing is Python-only.

### How baselode compares to other OSS compositors

| Feature | dhcomp | PyGSLIB | baselode |
|---|---|---|---|
| Soft-boundary | ✓ | ✓ | ✓ (default) |
| Hard-boundary by coded domain | ✓ | ✗ | ✓ |
| Residual rules (`discard` / `add_to_previous` / `distribute`) | ✗ | `minlen` filter only | ✓ all three |
| True-thickness | ✗ | ✗ | ✓ |
| JS implementation | ✗ | ✗ | ✓ (soft + hard) |
| Pure-function pandas API | ~ | ✗ (needs `Drillhole` container object) | ✓ |

---

## Block Models

`baselode.blockmodel` treats a block model as a first-class primitive: a **grid definition** plus a **blocks table**.  Sub-blocking is built in — the definition fixes a *base block* size, and every block spans a whole number of base blocks in each axis, so a regular model is just the case where every block is one parent block.

```python
import baselode.blockmodel as blockmodel

definition = blockmodel.BlockModelDefinition(
    origin=(500000.0, 6900000.0, 290.0),   # world coords of the grid's minimum corner
    block_size=(5.0, 5.0, 5.0),            # base (sub-)block size
    n_blocks=(10, 8, 6),                   # grid extent in base blocks
    parent_size=(2, 2, 2),                 # parent block = 2x2x2 base blocks (10 m)
    rotation={"azimuth": 30.0},            # bearing of the grid y axis; dip / plunge optional
    crs="EPSG:32750",
)

model = blockmodel.load_blocks("blocks.csv", definition=definition)
# or, after model.save("out/model"): blockmodel.load_blocks("out/model.parquet", kind="parquet",
#                                                            metadata="out/model_meta.json")
```

### The blocks table

Two geometry encodings coexist on `model.blocks`; load either and the other is derived:

| Columns | Meaning |
|---|---|
| `i, j, k` | Base-cell index of the block's minimum corner |
| `ni, nj, nk` | Extent in base blocks (`1` = a single sub-block) |
| `x, y, z` | World centroid |
| `dx, dy, dz` | Block size along the grid axes |

Every other column is an attribute (`model.attribute_columns`).  Common source spellings (`xc/yc/zc`, `xinc`, `ix/iy/iz`, …) are normalised on load.

### Grid geometry

```python
definition.index_to_world(2, 4, 2, ni=2, nj=2, nk=2)   # centroid of a 2x2x2 block
definition.world_to_index(500010.0, 6900010.0, 292.5)   # base cell under a point
definition.bounds()      # axis-aligned world bbox of the rotated grid
definition.corners()     # the eight world corners
definition.to_dict()     # JSON-ready; BlockModelDefinition.from_dict() reverses it
```

Rotation is `azimuth` (bearing of the grid y axis, clockwise from north), `dip` (tilts the y axis down) and `plunge` (tilts the x axis down), applied plunge → dip → azimuth.  Legacy metadata with `origin.rotation_deg` is read as azimuth.

### Validation

```python
report = model.validate()
# {"summary": {"error": 0, "warning": 0, "info": 0}, "issues": [...]}
```

| Check | Severity | Meaning |
|---|---|---|
| `alignment` | error | Min corner off the base grid, or a size that is not a whole number of base blocks |
| `index_consistency` | error | Supplied `i, j, k, ni, nj, nk` disagree with `x, y, z, dx, dy, dz` |
| `within_grid` | error | Block cells fall outside `n_blocks` |
| `overlap` | error | Two blocks claim the same base cell (found by walking cells, not by an O(n²) scan) |
| `duplicate_index` | error | Identical `i, j, k, ni, nj, nk` |
| `parent_containment` | warning | A block straddles a parent boundary (it can't be aggregated to one parent) |
| `nan_centre` | error | Missing centroid |

### Sub-block operations

```python
fine    = model.regularize()                         # every block -> its base blocks
parents = model.to_parent_blocks(density_col="density")   # mass-weighted means, majority for categoricals
parents.blocks[["n_subblocks", "fill_fraction"]]   # how much of each parent was covered

row = model.block_at(500010.0, 6900010.0, 292.5)   # row position of the covering block, or None
model.sample_at([[500010.0, 6900010.0, 292.5]], attributes=["grade"])

model.select({"classification": "ore"})           # same criteria forms as filtered_volume
model.clip({"max_z": 300.0})
```

Aggregation rules can be overridden per column (`"mean"`, `"sum"`, `"min"`, `"max"`, `"majority"`, `"first"` or a callable).  The density column is always volume-weighted so that parent tonnage equals sub-block tonnage; `tonnage()` and `grade_tonnage()` honour `fill_fraction` on aggregated models for the same reason.

### Tonnage and grade-tonnage

```python
model.tonnage(density_col="density")                       # sum(volume * density)
model.tonnage(density=2.7, criteria={"rock_type": "fresh"})
model.grade_tonnage("grade", cutoffs=[0.0, 0.5, 1.0], density_col="density")
# -> DataFrame: cutoff, n_blocks, volume, tonnes, grade (tonnage-weighted), metal
```

### Comparing two models

```python
result = model_a.diff(model_b)          # both regularized and joined on (i, j, k)
result["summary"]                        # added / removed / changed / unchanged cell counts
result["cells"]                          # per cell: status, <attr>_a, <attr>_b, <attr>_delta
```

Both models must share origin, base block size and rotation (`definition.same_grid(other)`); extents and parent structure may differ.

### Legacy metadata

Models loaded with the older `*_meta.json` shape (`origin` + `min_block_size` + `max_block_size` + `bbox_3d`) get a definition derived from those fields, and the legacy attributes (`bbox_3d`, `outline_2d`, `max_block_size`, …) are still populated.  A model with no metadata at all still supports volume and attribute statistics; grid-aware operations raise `ValueError` until a definition is attached.

## Visualization

### Map

Plot collar locations on an interactive Folium or Plotly map.

```python
import baselode.map as bmap

# Create a Folium map
m = bmap.map_collars(collars, tooltip_cols=["hole_id", "elevation"])
m.save("collar_map.html")
```

### 2D Strip Logs

Plotly-based multi-track strip logs with depth increasing downward.

```python
import baselode.drill.view as view

fig = view.plot_striplog(
    assays,
    hole_id="MY_HOLE_001",
    columns=["au_ppm", "ag_ppm", "lithology"],
)
fig.show()
```

The strip-log renderer automatically classifies columns as:

- **Numeric** — line + marker plot with optional interval error bars
- **Categorical** — banded colour rectangles
- **Structural** — tadpole symbols for alpha/beta measurements
- **Comments** — free-text annotations at depth

Numeric and categorical tracks hover **horizontally along depth** (`hovermode="y unified"`): hovering shows a spike line at the depth and a single box listing each trace's value there.

### Numeric chart types

A numeric track is drawn with `plot_drillhole_trace(df, value_col, chart_type=...)`. Beyond `"markers"`, `"line"`, and `"markers+line"`:

```python
# Bar: each bar is sized to its own interval (thickness = to − from), so the
# sampled extent is shown by the bar itself — no error bars.
view.plot_drillhole_trace(df, "au_ppm", chart_type="bar")

# Graded line: markers coloured by value on the magma ASSAY_COLOR_PALETTE_10
# ramp, with a colour bar.
view.plot_drillhole_trace(df, "au_ppm", chart_type="colored-line")

# Filled line: the area between the curve and zero is shaded with the series
# colour at alpha 0.35 — quick visual weight for grade runs.
view.plot_drillhole_trace(df, "au_ppm", chart_type="filled-line")

# Stepped line: honours interval extents (blocked / composited assays) — the
# value is drawn flat from `from` to `to` with a vertical jump at boundaries.
view.plot_drillhole_trace(df, "au_ppm", chart_type="step-line")

# Heat strip: value → colour ramp filling the full track width (continuous
# grade display); hover reports the value and interval.
view.plot_drillhole_trace(df, "au_ppm", chart_type="heat-strip")
```

#### Log-scale value axis

Pass `log_scale=True` to switch the value axis to a log scale — useful for assays spanning orders of magnitude. It applies to the `bar`, `markers`, `markers+line`, `line`, `filled-line`, `step-line`, and `two-curve` chart types and is silently ignored elsewhere. Values ≤ 0 are dropped from the axis by Plotly but keep their raw value in hover.

```python
view.plot_drillhole_trace(df, "au_ppm", chart_type="line", log_scale=True)
```

#### Colour a numeric track by a categorical column

Pass `color_by` to colour a numeric line or bar track by a *separate* categorical column (e.g. lithology), joining each numeric interval to the categorical interval that contains its mid-depth. A per-category legend is added.

```python
view.plot_drillhole_trace(
    df, "au_ppm", chart_type="markers+line",
    color_by="lithology", colour_map="lithology",
)
```

#### Multiple assays in one track

Plot several numeric columns together — either overlaid stacked areas or horizontal stacked bars. Each assay is aligned onto a shared depth grid; below-detection (negative) values are floored at 0 while the hover still reports the true value.

```python
# Stacked filled areas (raw values), one band per assay.
view.plot_multi_assay(df, ["au_ppm", "cu_ppm", "as_ppm"], mode="multi-line")

# Horizontal stacked bars per interval.
view.plot_multi_assay(df, ["au_ppm", "cu_ppm"], mode="multi-stacked")

# Equivalently through the dispatcher:
view.plot_drillhole_trace(
    df, "au_ppm", chart_type="multi-stacked", multi_props=["cu_ppm", "as_ppm"],
)
```

#### Two-curve fill (cross-plot track)

Compare two numeric curves with the region between them shaded by dominance — the classic neutron–density display. Both columns are aligned onto the union of their depth grids and the shading is split at every crossing: where A > B the fill uses A's colour at alpha 0.4, where B > A it uses B's.

```python
view.plot_two_curve_fill(df, "density", "neutron")

# Colours default to the commodity colour for each column name, falling back
# to MULTI_SERIES_COLORWAY[0] / [1]; both are overridable, and log_scale works.
view.plot_two_curve_fill(df, "au_ppm", "cu_ppm", color_a="#8b1e3f", log_scale=True)

# Or through the dispatcher as a multi-property chart type: value_col is
# curve A and the first multi_props entry is curve B.
view.plot_drillhole_trace(df, "density", chart_type="two-curve", multi_props=["neutron"])
```

#### Percent-composition track

Divided horizontal stacked bars per interval — one trace per component in `value_cols` order. With `normalize=True` (default) each interval's components are scaled to fractions of their sum and the axis is fixed to [0, 1] with percent ticks; pass `normalize=False` to stack raw values. Intervals whose components are all null/zero are skipped and negative values are clamped to 0 for the bar (raw value stays in hover).

```python
view.plot_composition_log(
    df, ["sand_pct", "silt_pct", "clay_pct"],
    colour_map={"sand_pct": "#F5CBA7", "silt_pct": "#90A4AE", "clay_pct": "#607D8B"},
)

# Or through the dispatcher: value_col plus multi_props are the components,
# in stack order.
view.plot_drillhole_trace(
    df, "sand_pct", chart_type="composition", multi_props=["silt_pct", "clay_pct"],
)
```

#### Lithology pattern / hatch fills

Categorical band tracks (`plot_strip_log`, `plot_categorical_trace`) accept a `pattern_map` — category → Plotly pattern shape (`"/"`, `"\\"`, `"x"`, `"-"`, `"|"`, `"+"`, `"."`, or `""` for solid) — rendered as a light white hatch over the band colour. Lookup is case-insensitive like the colour maps, and a built-in `"lithology"` map ships with conventional hatches (sandstone `.`, shale `-`, limestone `+`, basalt `x`, …).

```python
view.plot_strip_log(
    geology_df, label_col="lithology",
    colour_map="lithology", pattern_map="lithology",
)

# Custom maps work the same way; unmapped categories stay solid.
view.plot_strip_log(geology_df, label_col="lithology", pattern_map={"BIF": "-"})
```

#### Depth-pinned annotations

Pin free-text notes at depth: a tick at the track's left edge with the text alongside. Long notes are word-truncated to ~40 characters for display with the full text in hover. The output composes with the other tracks, so an annotations track can sit beside numeric / categorical tracks.

```python
view.plot_depth_annotations(structures, depth_col="depth", text_col="comments")

# Or through the dispatcher as the "annotations" chart type for a comment
# column. Depth is resolved per row: a measured `depth` (or `mid`) column is
# used directly, and interval tables fall back to from/to mid-depths.
view.plot_drillhole_trace(structures, "comments", chart_type="annotations")
```

### Structural tracks

#### Alpha/beta to dip and dip direction

Convert core-frame alpha/beta measurements to true dip / dip direction given the hole orientation at the measurement depth. Vectorised with numpy — scalars or arrays.

```python
from baselode.drill.structural import alpha_beta_to_dip_azimuth

dip, dip_direction = alpha_beta_to_dip_azimuth(
    hole_dip=-60,      # survey convention: negative = downward
    hole_azimuth=90,   # degrees clockwise from north
    alpha=45,          # acute angle between the plane and the core axis
    beta=120,          # clockwise (looking downhole) from the bottom-of-hole line
)
```

For a near-vertical hole the bottom-of-hole reference line is degenerate; the reference falls back to north projected perpendicular to the core axis (beta is then measured clockwise from north).

#### Split dip / azimuth tracks

Plot dip magnitude and dip-direction azimuth as two side-by-side tracks sharing one reversed depth axis: dip on a fixed [0, 90] axis, azimuth on a fixed [0, 360] axis with ticks every 90°. Pass `color_by` (e.g. defect type) for one trace per category with a legend shared across both tracks.

```python
view.plot_dip_azimuth_log(structures, color_by="defect")

# Or through the dispatcher as the "dip-azimuth" chart type — the frame
# carries the depth/dip/azimuth columns for structural tables.
view.plot_drillhole_trace(structures, "dip", chart_type="dip-azimuth")
```

Tadpole plots (`view.plot_tadpole_log`) and categorical point logs (`view.plot_point_log`) complete the structural track set. Point logs are also a dispatcher chart type for categorical columns — `chart_type="point-log"` places one marker per row at its measured depth (or interval mid-depth), with a distinct x-position, colour, and symbol per category:

```python
view.plot_drillhole_trace(structures, "defect", chart_type="point-log")
```

See [Structural observations](/guide/structural-observations) for how plane orientations and plotting depth are interpreted.

### Plotly templates

Baselode ships two named Plotly templates.

| Module | Template name | Appearance |
|---|---|---|
| `baselode.template` | `"baselode"` | White background, Inter font, neutral grey grid |
| `baselode.baselode_dark_template` | `"baselode-dark"` | Dark background (`#1b1b1f`), Inter font, subtle warm grid |

Importing either module registers the template with Plotly's global registry:

```python
import baselode.template                  # registers "baselode"
import baselode.baselode_dark_template    # registers "baselode-dark"

fig = view.plot_strip_log(assays, hole_id="MY_001", columns=["au_ppm"])
fig.update_layout(template="baselode-dark")
fig.show()
```

You can also pass a template directly to the view helpers to avoid globals:

```python
from baselode.baselode_dark_template import BASELODE_DARK_TEMPLATE

fig = view.plot_drillhole_trace(df, "au_ppm", template=BASELODE_DARK_TEMPLATE)
```

#### Building a custom template

Any `plotly.graph_objects.layout.Template` object (or plain dict with a `layout` key) can be passed as `template`.  You do not need to register it in the Plotly registry.

```python
import plotly.graph_objects as go

MY_TEMPLATE = go.layout.Template(
    layout=go.Layout(
        paper_bgcolor="#0f1117",
        plot_bgcolor="#0f1117",
        font=dict(family="JetBrains Mono, monospace", color="#e2e8f0", size=13),
        colorway=["#38bdf8", "#34d399", "#fb923c", "#f472b6", "#a78bfa"],
        xaxis=dict(showline=False, showgrid=True, gridcolor="#1e293b",
                   tickfont=dict(color="#94a3b8")),
        yaxis=dict(showline=False, showgrid=True, gridcolor="#1e293b",
                   tickfont=dict(color="#94a3b8")),
        hoverlabel=dict(bgcolor="#1e293b", bordercolor="#38bdf8",
                        font=dict(color="#e2e8f0", size=12)),
    )
)

fig = view.plot_drillhole_trace(df, "au_ppm", template=MY_TEMPLATE)
```

### Colour mapping

#### Automatic commodity colours

Baselode automatically detects commodity elements in column names and applies a matching colour.  A column called `Au_ppm`, `au_ppb`, or `AU` will all render in gold; `Cu_pct` will render in copper-brown.

No configuration is required — pass the column name to `plot_drillhole_trace` and detection is automatic.

#### Built-in semantic colour maps

For categorical strip logs (geology codes, lithology, alteration) two built-in maps are available:

| Name | Contents |
|---|---|
| `'commodity'` | 18 commodity elements (Au, Ag, Cu, Fe, Ni, …) |
| `'lithology'` | ~30 common rock types (granite, basalt, shale, …) |

```python
from baselode.colours import get_colour, LITHOLOGY_COLOURS

fig = view.plot_geology_strip_log(
    geology_df,
    colour_map="lithology",    # use the built-in lithology map
)

# Or look up individual values
colour = get_colour("granite", LITHOLOGY_COLOURS)   # '#EF9A9A'
```

#### Custom colour maps

Supply any dict mapping category strings to CSS colour values:

```python
ALTERATION_COLOURS = {
    "potassic":       "#e53e3e",
    "phyllic":        "#d69e2e",
    "propylitic":     "#38a169",
    "argillic":       "#3182ce",
    "silicification": "#805ad5",
}

fig = view.plot_geology_strip_log(
    geology_df,
    label_col="alteration_type",
    colour_map=ALTERATION_COLOURS,
)
```

Lookup is case-insensitive, so `"Potassic"` and `"potassic"` both match.  Categories absent from the map fall back to a built-in rotation palette.

### 3D Payload

Prepare 3D geometry payloads for the JS Baselode3DScene viewer:

```python
import baselode.drill.view_3d as view3d

segments = view3d.traces_as_segments(traces)
tubes     = view3d.intervals_as_tubes(assays, color_by="au_ppm")
```

These payloads can be serialised to JSON and consumed by the JavaScript `Baselode3DScene` component.

### Chat Tool UI

The JavaScript package draws ten widgets in chat apps: single- and
multi-hole strip logs, a 3D scene, a geophysics raster, a map and five charts (see the JavaScript guide's Tool UI
section). A Python backend can give a model the widgets as tools, build their
payloads from DataFrames and check a payload before sending it.

Tool definitions carry a name, a description written for the model and the
payload's JSON Schema. Map them onto your model API:

```python
import baselode.tool_ui.definitions as tool_ui_definitions

tools = [
    {'name': d['name'], 'description': d['description'], 'input_schema': d['inputSchema']}
    for d in tool_ui_definitions.tool_definitions(kinds=['strip-log', 'scatter-plot'])
]
```

For the OpenAI Responses API use `{'type': 'function', 'name': ..., 'description': ...,
'parameters': d['inputSchema'], 'strict': False}`; for MCP, `inputSchema` as is.
`tool_definitions(tool_names={'strip-log': 'show_log'})` renames a tool; register
the widget under the same name in the chat UI.
`kind_for_tool_name(name)` maps a model's tool call back to its widget.

Builders turn DataFrames into payloads. Rows keep only the columns drawn,
missing values become `None` and NumPy values plain Python ones:

```python
import baselode.tool_ui.builders as tool_ui_builders

log = tool_ui_builders.strip_log_payload(
    assays, hole_id='DH001',
    tracks=['cu_ppm', {'property': 'au_ppm', 'chart_type': 'bar', 'log_scale': True}, 'lithology'],
    property_meta={'cu_ppm': {'label': 'Cu', 'unit': 'ppm'}},
)
scatter = tool_ui_builders.scatter_plot_payload(samples, 'cu_ppm', 'au_ppm', color_by='zone', log_x=True)
```

`strip_log_grid_payload(intervals, hole_ids=None, tracks=None, ...)` builds the
multi-hole strip log from rows with a `hole_id` column: every hole, or the
holes listed, left to right, with tracks chosen from all of their rows.
`hole_labels` and `metadata` are dicts keyed by hole id.

`map_payload(data, ...)` builds the map from a GeoDataFrame of any
geometries, a GeoJSON FeatureCollection, or a DataFrame of points such as one
row per collar. A DataFrame's points are read from `easting` and `northing`
with their `crs` (from the `crs` column when it holds one code, or the `crs`
argument), or else `longitude` and `latitude`; `x` and `y` name other
columns. A GeoDataFrame uses its own crs. `id_column` names the features
(default `hole_id`), `color_by` colours them by a grade (a colour ramp) or a
category, `size_by` sizes points, and `properties` adds columns to show when
the user points at a feature. A CRS the widget can't convert itself (outside
the Australian MGA and AMG zones and WGS84 UTM) is converted to longitude and
latitude with pyproj. Features without usable coordinates are left out with
a warning, as are features that would sit off the widget's map. The map is a
plan view, so positions are sent as x and y only, and polygon rings are
closed. `max_features` samples the features that can be drawn;
`max_vertices` thins lines only, keeping both ends of each (four positions of
a closed line), while points and polygons are sent whole.

`point_features(frame, ...)` and `trace_lines(traces, ...)` turn collars and
desurveyed traces into GeoDataFrames, to draw together with tenements or
other shapes. Both put their geometry in a column named `geometry` (the
points replace a `geometry` column of geometries, such as `load_collars`
makes), so `pandas.concat` combines them when they share a coordinate
system; otherwise convert one with `to_crs` first:

```python
import pandas as pd

holes = pd.concat([
    tool_ui_builders.point_features(collars),
    tool_ui_builders.trace_lines(plan_traces, crs='EPSG:28351'),
])
prospect_map = tool_ui_builders.map_payload(
    holes, color_by='max_au_ppm', properties=['depth'],
)
```

`strip_log_payload` needs `from` and `to`, or `depth`, and refuses to plot
depth, coordinate and id columns, which the widget cannot draw. Without
`tracks` it adds one track per numeric or categorical column with data.
`histogram_payload`, `box_plot_payload`, `violin_plot_payload` and
`ternary_plot_payload` cover the other charts, and
`GeophysicsRaster.to_tool_ui_payload()` the raster. The 3D scene has no
builder yet.

Check a payload, from a builder or a model, with the `toolui` extra
(`pip install 'baselode[toolui]'`):

```python
import baselode.tool_ui.validation as tool_ui_validation

issues = tool_ui_validation.validate_tool_ui_payload('strip-log', log)
# [] when valid, else [{'path': 'tracks[0].chartType', 'message': ...}, ...]
tool_ui_validation.check_tool_ui_payload('scatter-plot', scatter)  # raises ToolUiPayloadError
```

The check also catches values JSON cannot hold, such as NaN or NumPy numbers.
It first upgrades a payload saved in an older format, as the widgets do:
`baselode.tool_ui.versions.result_version()` is the current payload format
version (1), a payload without `version` is version 1, and
`upgrade_tool_ui_payload(kind, payload)` does the upgrade on its own. The
JavaScript guide's "Payload versions" section describes the policy.

Keep payloads small: they go into the chat transcript and usually back into
the model's context. `baselode.tool_ui.limits.size_limits()` gives the
recommended largest sizes: 1,000 strip-log rows, 10 holes and 3,000 rows for
the multi-hole strip log, 2,000 chart rows, 40,000
raster cells per band, 2,000 collars and 20,000 trace points for the collar
map and, for the 3D scene, 200 holes and 20,000 trace points. They are guidance, not checks. Builders warn with a
`ToolUiSizeWarning` when a payload is larger, and thin it when asked:

```python
scatter = tool_ui_builders.scatter_plot_payload(assays, 'cu_ppm', 'au_ppm', max_rows=2000, seed=0)
log = tool_ui_builders.strip_log_payload(intervals, hole_id='GSWA-001', max_points=1000)
```

`max_rows` keeps a seeded random sample, in order. `max_points` merges
neighbouring intervals, never across an unsampled gap: numbers become the
length-weighted mean and categories take the value covering the most depth. `sample_rows` and
`merge_strip_log_points` in `baselode.tool_ui.limits` do the same on their
own, and pick exactly the rows the JavaScript helpers pick.
`GeophysicsRaster.to_tool_ui_payload()` block-averages to 40,000 cells by
default.

---

## Geophysics rasters

`baselode.geophysics` provides an in-memory, bands-first raster model for
magnetics, radiometrics, gravity, conductivity grids, and other gridded
geophysics. It preserves the numeric cells, GDAL affine transform, CRS,
no-data value, band names, and source metadata without taking a dependency on
any inversion package.

ER Mapper `.ers` grids (the usual format for Australian government
geophysics) load natively. Other formats need Rasterio/GDAL:

```bash
pip install 'baselode[raster]'   # GeoTIFF/COG, ENVI and other GDAL formats
```

```python
import baselode.geophysics

tmi = baselode.geophysics.load_raster('regional_tmi.ers')
print(tmi.band_names, tmi.crs, tmi.cell_size, tmi.metadata['units'])
```

Raster arrays are always shaped `(band, row, column)`, matching GDAL/Rasterio.
The affine transform is `(a, b, c, d, e, f)` where `x = a * column + b * row + c`
and `y = d * column + e * row + f`.

### Filtering

Separate regional and residual fields with wavelength filters. Cut-offs are in
linear CRS units (metres for MGA grids). Reproject geographic grids to a
suitable projected CRS before filtering or computing enhancements:

```python
regional = baselode.geophysics.low_pass(tmi, wavelength=5000)
residual = baselode.geophysics.high_pass(tmi, wavelength=5000)
targets = baselode.geophysics.band_pass(tmi, long_wavelength=5000, short_wavelength=400,
                                        method='butterworth', order=4)
print(residual.metadata['processing'])
```

Standard potential-field enhancements return new rasters too. Reduce TMI to
the pole with the survey's field inclination and declination before taking
derivatives:

```python
rtp = baselode.geophysics.reduce_to_pole(tmi, inclination=-55.2, declination=1.4)
first_vd = baselode.geophysics.vertical_derivative(rtp)            # order=2 for 2VD
edges = baselode.geophysics.total_horizontal_derivative(rtp)
tilt = baselode.geophysics.tilt_derivative(rtp)                   # degrees
sources = baselode.geophysics.analytic_signal(tmi)
deeper = baselode.geophysics.upward_continuation(tmi, height=500)  # CRS units
```

### Sampling grids at drillholes

Read grid values at collars, surface samples or desurveyed trace stations to
compare geophysics with assays. Pass `crs` when the points are in a different
coordinate system from the grid; GSWA grids are often GDA94 lat/long while
collars are in MGA:

```python
import baselode.drill.data
import baselode.drill.desurvey

bouguer = baselode.geophysics.load_raster('Peak_Hill-Collier_Bouguer.ers')   # EPSG:4283
collars = baselode.drill.data.load_collars('collars.csv')                    # MGA zone 50

collars = baselode.geophysics.sample_table(bouguer, collars, column='bouguer', crs='EPSG:28350')

traces = baselode.drill.desurvey.minimum_curvature_desurvey(collars, surveys)
traces = baselode.geophysics.sample_table(bouguer, traces, column='bouguer', crs='EPSG:28350')
```

`method='bilinear'` (the default) interpolates between cell centres;
`method='nearest'` takes the containing cell. Points off the grid, or next to
a gap, come back as `NaN` instead of an invented value.

Sample along a section line with `sample_profile`. Stations are spaced in the
line's units, so give its vertices in a projected CRS:

```python
profile = baselode.geophysics.sample_profile(
    bouguer, [(452000, 7150000), (461500, 7153200)], spacing=50, crs='EPSG:28350',
)
profile.plot(x='distance', y='value')
```

### Residuals, cropping and gaps

Combine grids on the same cell layout, cut them to an area, and fill
dropouts before Fourier processing:

```python
regional = baselode.geophysics.upward_continuation(tmi, height=1000)
residual = baselode.geophysics.combine(tmi, regional, 'subtract')

area = baselode.geophysics.crop(residual, (402000, 6488000, 418000, 6502000))
tenement = baselode.geophysics.clip(residual, tenement_polygon)  # Shapely, GeoJSON or [(x, y), ...]

filled = baselode.geophysics.fill_gaps(tmi, max_distance=5)  # gaps within 5 cells of data
first_vd = baselode.geophysics.vertical_derivative(filled)
```

### Saving grids

```python
baselode.geophysics.save_raster(residual, 'residual.ers')   # header + data file, NumPy only
baselode.geophysics.save_raster(residual, 'residual.tif')   # needs baselode[raster]
```

Each step is recorded in `metadata["processing"]`, so a saved grid can be traced
back through the operations that made it.

### Hillshade and colour

```python
shade = baselode.geophysics.hillshade(tmi, azimuth=45, altitude=30)  # z_factor='auto'
rgba = baselode.geophysics.colourize(
    tmi.band(1), palette='turbo', stretch={'mode': 'equalize'}, nodata=tmi.nodata,
    shade=shade, shade_strength=0.6,
)
```

`stretch` is relative (`{'mode': 'relative', 'low': 2, 'high': 98}`, the
default), absolute (`{'mode': 'absolute', 'min': -200, 'max': 400}`) or
histogram-equalised (`{'mode': 'equalize'}`).

### Viewing in chat

`to_tool_ui_payload()` builds a `baselode_geophysics_raster` Tool UI result.
It keeps one band, block-averages it to a chat-sized grid (160,000 cells by
default) and leaves the display settings to the browser viewer, which shows a
static image with a colour bar and cursor read-out:

```python
result = residual.to_tool_ui_payload(
    title='TMI residual (5 km high-pass)',
    palette='turbo',
    stretch={'mode': 'equalize'},
    hillshade={'enabled': True, 'azimuth': 45, 'altitude': 30, 'zFactor': 'auto'},
)
```

`GeophysicsRaster` does not depend on SimPEG. Its array, transform, CRS, and
no-data fields are intentionally suitable inputs for a future explicit
SimPEG mesh/model adapter, while leaving inversion decisions to the caller.

---

## Using with Jupyter Notebooks

Example notebooks are provided in the repository under [`notebooks/`](https://github.com/darkmine-oss/baselode/tree/main/notebooks):

| Notebook | Description |
|---|---|
| `example_drill_tour.ipynb` | End-to-end tour of `baselode.drill` — loaders, map, strip logs, desurvey, compositing, interval algebra, validation, `DrillholeSet`, OMF |
| `example_drillhole_set.ipynb` | `DrillholeSet` composition root focused walkthrough |
| `example_omf_export.ipynb` | GSWA → OMF round-trip focused walkthrough |
| `example_darkmine_vault_api.ipynb` | Pull drillhole data from the Darkmine Vault API |

Open the tour locally:

```bash
pip install baselode jupyter
jupyter notebook notebooks/example_drill_tour.ipynb
```

### Block-model gravity and magnetics

Use `baselode.geophysics.describe_block_forward()` for the v1 contract and
`prepare_block_forward(request)` for core-only preparation. For a live pandas-backed model, call `prepare_block_model_forward(model, options)`,
where options contains every request field except schema/version/model. It maps
pandas missing cells to explicit JSON null and returns the same portable preparation
report; call `calculate_block_forward(report["request"])` after checking state.
The primitive JSON contract accepts a definition.to_dict() and records snapshot
whose missing cells are JSON null. Raw pandas to_dict("records") can contain NaN/NA;
use the model helper to normalize those without replacing required active values.
`test/data/block_forward_example.json` is an executable two-cell example.
Declare frame ID equal to definition CRS, known metre/up datum, string cell-ID
column, explicit boolean active column (or null for all cells), density contrast
mapping in kg/m^3 or world Cartesian magnetisation components in A/m. No values,
units or inducing field are inferred. Grid indices are authoritative; supplied
complete centroids/sizes must agree within absolute 1e-6m. Nonzero rotation and
partial `fill_fraction` need explicit resolved geometry and return `needs_input`.
Active overlap is rejected; touching faces are allowed.

`calculate_block_forward(request)` requires `pip install 'baselode[potential-fields]'`.
Its result preserves input, active/inactive IDs, batches, fields, units and optional
property sensitivities. Batch size1..64 changes execution partition only; all
magnetic vectors accumulate before exact TMI. Existing prism size/aspect/far-field
and magnetic exclusion limits apply to every active cell-point pair. Global caps:
512 cells,1024 points,32768 pairs; sensitivities4096 gravity or2048 magnetic pairs.
This is a bounded uniform-cell forward model, not arbitrary-scale block inversion.

Block numerical accumulation evaluates each active prism separately and keeps
one compensated source-order sum across all prepared batches. This avoids
rounding multi-source batch totals before cancellation. Prepared batches, their
point/frame data and the replay request are independent mutable snapshots.

### Bounded density inversion

`describe_density_inversion()` publishes v1 request/validation/result schemas.
`validate_density_inversion(request)` is core-only; `invert_density(request)`
requires `pip install 'baselode[inversion]'`. Start from
`test/data/density_inversion_example.json`: one cell with a known 1000kg/m^3
contrast. Supply an unrotated block forward template with every active density
zero and sensitivities enabled. Inversion does not silently ignore an existing
nonzero model: the reference belongs explicitly in the ordered parameter rows.
Each row declares cell ID, density parameter, lower/upper kg/m^3, reference and
positive scale. Observations require complete ID/coordinate coverage, explicit
gravity_g_down mGal anomaly/disturbance/reference context and supplied positive
independent standard deviations. No field/datum conversion or error is inferred.

For `z=(density-reference)/scale`, the minimised objective is:

```
sum(((A*density-observed)/sigma)**2)
+ reference_weight * sum(z**2)
+ smoothness_weight * sum(edge.weight * (z_a-z_b)**2)
```

Smoothing acts on **scaled deviations from the reference**, not raw densities.
Edges are explicit distinct cell-ID pairs; adjacency, depth weighting and a
regularisation strength are never guessed. Weights are objective multipliers,
not their square roots. Zero penalties are valid when independent data determine
the model. A regularised underdetermined fit reports data nullity separately;
it does not establish unique geology or posterior uncertainty.

Dense bounded-variable least squares uses SciPy BVLS and an exact dense subsolve
([SciPy documentation](https://docs.scipy.org/doc/scipy-1.15.3/reference/generated/scipy.optimize.lsq_linear.html)).
The augmented scaled operator must have full column rank and condition below the
caller limit. After solver termination, shape/finiteness/bounds/active flags and
projected-gradient convergence are checked. Output includes fitted parameters,
a reusable `fitted_forward_request`, re-executed forward predictions, residual QC,
physical operator/weighted column norms, objective terms, rank/singular values and
solver evidence. Failures withhold all models and numerical outputs.

V1 budgets are16 active cells,128 observations,2048 pairs,128 smoothing edges and
1..1000 requested BVLS iterations (initialisation is additional and bounded by the
small parameter count). Values are within +/-1e8mGal, sigma1e-8..1e8mGal, scale
1e-6..100000kg/m^3, and dimensionless bound width1e-8..1e8. Existing prism geometry
limits apply. This is an inspectable small dense solver, not a survey-scale engine.

The extra pins SciPy1.15.3 on Python3.10 and1.17.1 on Python3.11+, with pinned
Harmonica0.7.0/Choclo0.3.2. Versions are recorded in reports. On current macOS,
use Python3.11+; old SciPy1.15.3 binary wheels have an upstream loader problem
([SciPy issue](https://github.com/scipy/scipy/issues/25635)). Core validation works
without numerical extras. No fallback numerical implementation is substituted.

The `all` extra includes the same solver pins. Missing or differently versioned
solver installations raise an actionable ImportError naming `baselode[inversion]`.
The normalized target magnitude must be <=1e40 after matrix scaling; execution
returns `needs_input` for more extreme scaling. Fitted property columns must be
distinct from geometry, ID, active-mask and fill-fraction columns.

### Induced scalar susceptibility inversion

`describe_susceptibility_inversion()`, `validate_susceptibility_inversion(request)`
(core) and `invert_susceptibility(request)` (`inversion` extra) reuse the bounded
L2 solver for one SI, dimensionless susceptibility per active cell. Start with
`test/data/susceptibility_inversion_example.json`: the independent analytic
cube-axis field is67.39119311870337nT for susceptibility0.01 and a50000nT vertical
inducing field. Bounds/reference may include weak negative susceptibility; v1
bounds are[-0.1,0.1], scale1e-8..0.1. Other solver/data/resource limits match density.

Supply a magnetic block template with zero Cartesian J components in distinct
property columns, external observation points and min-distance, a known constant
background vector in nT, and matched supplied-sigma TMI anomalies. Explicit
`magnetic_assumptions` declares `model="induced_only_no_demagnetization"`,
`objective="linear_tmi"`, `background_reference_id` matching the observation
context, and `max_response_to_background_ratio` in1e-12..0.05. Native validation
checks the observed anomaly/background ratio. Numerical execution checks the
**full fitted vector** ratio, including transverse fields; failure needs input.

The mapping is `J_A_m = chi_SI * B0_nT * 1e-9 / mu0`, with the released prism
CODATA2022 permeability1.25663706127e-6N/A^2. Operator columns are the unit-J
responses projected along the fixed field and combined with this H0 vector.
Reports retain B0/H0/permeability, fitted susceptibility and the reusable J block
forward request. No inducing field, magnetisation direction, error or prior is
inferred; demagnetisation and remanence require a different declared physical model.

The objective QC in `misfit` uses linear TMI. `exact_tmi_misfit` separately compares
the full vector-magnitude TMI against the same observations/sigma. Inspect both
before accepting a fit at the supplied precision: a small response/background
ratio can still leave measurable linearisation error. Exact TMI here is the
magnitude of the **same uniform-J model**; it does not add demagnetisation or
remanence. The inversion fits the linear objective and exposes this distinction.
Data nullity, sensitivity, objective terms, explicit L2 edges/reference, bounds,
conditioning and KKT convergence remain visible; no unique geology or posterior
uncertainty is implied by convergence.

### Magnetic vector inversion (MVI)

`describe_magnetic_vector_inversion()`, `validate_magnetic_vector_inversion(request)`
(core) and `invert_magnetic_vector(request)` (`inversion` extra) fit independent
world Cartesian Jx/Jy/Jz in A/m. The shared
`test/data/magnetic_vector_inversion_example.json` uses an analytic cube tensor:
three vector-component observations recover J=(0.2,-0.3,1.1)A/m. This fixes geometry;
it does not infer source shape, induced/remanent decomposition or geographic angles.

Supply a zero-J magnetic block template with distinct property columns, external
points/min-distance and ordered parameters: each active cell in input order,
then magnetization_x_A_m, magnetization_y_A_m, magnetization_z_up_A_m. Every
component declares lower/upper/reference/scale in A/m. V1 bounds are within
+/-1000A/m, scales1e-6..1000A/m and scaled bound width1e-8..1e8. The same L2 objective
acts on scaled deviations from each component's reference. Each explicit cell
edge contributes a separate difference for all three components. Cartesian bounds,
scales and priors can favour directions; these choices remain in the result.

`observed` is an array of datasets. Each has the familiar context/records, exact
coverage of forward point IDs/coordinates, anomaly units nT and supplied positive
sigma. Explicit `magnetic_assumptions` sets
`model="uniform_cartesian_magnetization"`, known `background_reference_id`,
`error_model="independent_standard_deviations"` and one of:

- `objective="vector_components"`: one to three distinct bx/by/bz_up/b_down
  channels, with no repeated component or simultaneous bz_up/b_down. Set
  `max_response_to_background_ratio=null`; the background may explicitly be null.
  Component fields are linear in uniform J and need no weak-TMI approximation.
- `objective="linear_tmi"`: exactly one magnetic_tmi_anomaly dataset, a fixed
  nonnull background and explicit response/background cap1e-12..0.05. Native
  validation checks observed anomalies; execution checks the full fitted vector.
  Separate `exact_tmi_misfit` exposes magnitude linearisation error at supplied sigma.

The reference ID must match every dataset. Errors/covariances are not inferred;
correlated components require a different error model. Total data across channels
is capped at128, with16 active cells/48 parameters,128 explicit edges and the same
bounded solver/conditioning policies. Every dataset must cover the declared points.

Results include per-cell `magnetization` (components, amplitude_A_m and
unit_direction in the declared x/y/up frame). Direction is null exactly at zero
amplitude. `predicted` and `misfit` are arrays in input channel order; operator
rows explicitly pair point ID and quantity so repeated IDs across channels are
unambiguous. The physical matrix, weighted column norms, total weighted data
misfit, separate reference/smoothing terms, active bounds, convergence and data
nullity/augmented rank remain visible. `fitted_forward_request` replays the full
model through the released forward adapter. Exact-TMI QC is null for component
objectives and an array for linear TMI; it is diagnostic, not a nonlinear objective.
A regularised fit selects a model under declared priors and geometry; it does not
establish geological uniqueness, posterior uncertainty or an induced/remanent split.

### Terrain-aware matrix-free potential fields

Python 3.12+ `pip install 'baselode[scalable]'` adds the pinned SimPEG 0.26.0,
discretize 0.13.0, geoana 0.9.0, Choclo 0.3.2 and SciPy 1.17.1 backend.
Core Python 3.10+ and JavaScript can describe/validate the same portable requests.
Existing small-prism and BVLS APIs retain their limits and Python support.

`describe_potential_field_operator()`, `validate_potential_field_operator(request)`
and `calculate_potential_field_operator(request)` describe, prepare and evaluate
regular Cartesian density, induced susceptibility or uniform Cartesian-J models.
Use `test/data/potential_field_operator_example.json` as a complete request.
Grid origin, cell sizes, shape, unique IDs, active flags and all values are explicit.
Cells use i-fastest order; J values are cell-major x/y/z_up. Coordinates are metres
in a known local x/y/up frame. Gravity is downward mGal for kg/m³ contrast;
magnetic components/linear TMI are nT for SI susceptibility or J in A/m.
Reference IDs and field semantics must be known, never inferred from coordinates.

Terrain is either explicitly null with policy `none`, or complete grid-node
heights with policy `exclude_intersecting`. Only cells wholly beneath the minimum
of their four supplied corner heights remain active. Intersecting/above/masked
IDs and nominal excluded volumes are reported; no partial-cell fill is guessed.
This conservative mask does not model subgrid topography or terrain uncertainty.

V1 supports 4096 total cells, 2048 effective active cells, 2048 total channel data,
6144 vector parameters and 4096 explicit smoothing edges. These schemas allow
300,000 input / 1,000,000 result JSON nodes, with 8MiB / 16MiB byte caps and the
shared depth limits; other schemas retain their smaller node budgets. Minimum cell size is
1m, aspect ratio at most20, combined span at most200km and observation offset /
minimum cell dimension at most1000. Magnetic observations must be external by
the supplied minimum distance. Complete supplied-sigma datasets must match IDs,
coordinates, units, quantity and reference. Distinct components may be combined;
linear TMI is a separate channel and requires fixed B0 and a weak-response cap.
The cap checks the full fitted vector, including transverse components.

`describe_potential_field_grid_inversion()`,
`validate_potential_field_grid_inversion(request)` and
`invert_potential_field_grid(request)` fit the same grids with bounded TRF/LSMR.
The complete example is `test/data/potential_field_grid_inversion_example.json`.
Declare zero active template values and every effective parameter in cell/component
order with physical lower/upper/reference/scale. For z=(m-reference)/scale the
objective is supplied-sigma data SSE + reference_weight*sum(z²) +
smoothness_weight*sum(weight_edge*(z_a-z_b)²), componentwise for J.
Reference weight must be positive; smoothing requires explicit edges.

Products, adjoints and weighted column norms use matrix-free kernels; no dense G
or dense SVD is allocated. The reported augmented condition upper bound is the
Frobenius norm divided by sqrt(reference_weight), a conservative prior-dependent
bound. Data rank is explicitly unknown. Diagnostics include independent adjoint
and projected-gradient checks, solver convergence, physical parameter bounds and
weighted column norms. Adjoint error is scaled by
||Ax||*||y|| + ||x||*||Aᵀy|| with only a binary64 tiny floor, so very small
fields retain a relative check. Active-bound flags follow the solver tolerance; a value
can be numerically close to a bound without a nonzero flag. The fitted request,
predictions and residual QC replay the declared geometry and parameter order.
Regularisation selects a model; convergence establishes no geological uniqueness,
posterior uncertainty, induced/remanent split or demagnetisation correction.

Explicit call/kernel-term budgets are shared across adjoint checks, norm estimation,
solver products and full-vector applicability checks. Exhaustion or numerical
failure withholds fitted values and predictions atomically. Workspace budget is a
conservative numeric-buffer estimate, excluding interpreter/JIT memory; it is not
an operating-system RSS cap. Caps target bounded larger tiles, not arbitrary
survey scale. Independent cube, volume-quadrature, dense-small adjoint/norm and
larger-grid subdivision tests cover signs, units, far offsets and ordering.

### Exact total-field magnitude modelling and inversion

Python3.12+ `baselode[scalable]` adds `calculate_exact_tmi_operator(request)`
and `invert_exact_tmi(request)`. Each also has a core `describe_*` / `validate_*`
API and complete shared `test/data/exact_tmi_*_example.json` requests. Native
JavaScript validation and TypeScript types use the same versioned contracts.
Existing linear-TMI APIs retain their weak-response guards.

The exact forward wrapper contains `operator_request` and a positive
`field_norm_floor_nT` (1e-8..1e6nT). Use susceptibility or Cartesian J, one
`magnetic_tmi_anomaly` channel, a known fixed background vector and an explicitly
null weak-response cap. The uniform-cell fields are superposed before computing
|B0+B|-|B0|. A rationalised difference preserves tiny anomalies. Component vectors,
total norms, exact predictions and separately labelled linear predictions remain
visible. The supplied norm floor applies at every forward/trial model; zero total
field is nondifferentiable. Any initial or trial model below the floor stops the
fit with `needs_input` / `context` and no fitted products. Revise the start, bounds
or floor; the solver does not replace the physical objective with a large
artificial residual or silently continue through a forbidden trial.

The inverse adds `initial_values` in effective cell/component parameter order,
complete context-matched independent-sigma observations, physical parameter
bounds/scales/reference and explicit positive L2 reference/optional edge terms.
`solver.method="trf_lsmr_exact_tmi"` selects bounded TRF with analytic Jacobian
u·G, where u=(B0+B)/|B0+B|; `max_function_evaluations` is1..200. Other tolerance,
inner-iteration and condition controls follow the grid inverse. All kernel/call
budgets remain shared across checks, initial/fitted fields and solver products.
A one-parameter fit uses a single explicit Jacobian column and TRF's exact
subproblem solver, avoiding the pinned SciPy LSMR two-dimensional-subspace edge
case. Larger fits use a matrix-free Jacobian/LSMR. `convergence.solver_backend`
records the chosen path; neither constructs dense sensitivity G.

Results return a `fitted_forward_request` for the exact forward API, exact
`misfit` and separate `linear_misfit`, initial predictions, objective terms,
physical bounds and independent projected-gradient evidence. Per-parameter
`weighted_column_norm_upper_bound` uses the full vector sensitivities. The
reported augmented GaussNewton condition upper bound uses those vector norms
and the positive reference penalty. It describes local GaussNewton conditioning,
not the true nonlinear Hessian; data rank remains unknown.

This objective is nonlinear. Solver success and stationarity establish neither
a local nor global minimum: both guarantee flags are false. A transverse
response can have a zero initial gradient while leaving substantial residuals.
Inspect exact residuals, alternative starting models and prior sensitivity before
accepting an interpretation. The tests include this stationary-start example,
strong/transverse recovery, scalar susceptibility, weak-limit agreement,
Jacobian finite differences/adjoints, resource failures and native negative replay.
No demagnetisation, induced/remanent split, posterior uncertainty or unique geology
is inferred. The terrain selection and bounded tile domain match the operator API.

### Sparse and compact potential-field inversion

`describe_sparse_potential_field_inversion()`,
`validate_sparse_potential_field_inversion(request)` (core) and
`invert_sparse_potential_field(request)` (Python3.12+ `scalable`) add explicit
componentwise IRLS to the linear density/susceptibility/J grid operator. The full
request is `test/data/sparse_potential_field_inversion_example.json`. Exact-TMI
with sparse penalties is not part of this API; linear TMI retains its supplied
observed/full-vector weak-response guards.

Declare initial physical values in parameter order, model/gradient p in[0,2] and
one to eight epsilon stages. For scaled model z=(m-reference)/scale and weighted
edge residual q=sqrt(edge.weight)*(z_a-z_b), each component contributes:

- p>0: phi_p(r,e)=(2/p)*((r²+e²)^(p/2)-e^p).
- p=0: phi_0(r,e)=log1p((r/e)²), a smooth logarithmic compactness penalty.
- p=2: phi_2(r,e)=r², exactly the existing L2 objective.

The objective is supplied-sigma data SSE + reference_weight*sum(phi_model(z)) +
smoothness_weight*sum(phi_gradient(q)). The 2/p normalization retains the L2
scale and continuous logarithmic limit; changing p changes penalty strength, so
compare data fit and priors. Epsilon values are dimensionless in these scaled
residuals, positive1e-6..10 and nonincreasing between stages, with at least one
strict decrease. Model sparsity applies to deviations from the supplied reference.
Weights, cell volumes, depth compensation and vector grouping are not inferred.
Componentwise J penalties/scales/bounds can favour Cartesian axes.

The local quadratic weight is (r²+e²)^(p/2-1). Positive reference weight keeps each
inner augmented quadratic full column rank mathematically; it does not establish
data rank or convexity of the actual p<1 objective. Bounded TRF/LSMR solves each
quadratic without dense G. `tolerance`, `max_iterations`, `lsmr_tolerance`,
`max_inner_iterations` and `condition_limit` retain the grid-inverse meanings.
`outer_tolerance` is1e-8..1e-3 and `max_outer_iterations` is1..100 per stage.

The independent inner projected-gradient target is
min(sqrt(tolerance),0.1*outer_tolerance)*(1+normalized_target_gradient_max).
SciPy uses a bound-distance-weighted stopping criterion; a successful proposal
can need further work to meet this separate certificate. The explicitly bounded
`max_polish_iterations` (0..64) permits clipped unit-gradient steps on the
Frobenius-normalized quadratic, whose Hessian norm is at most one. Every product
is charged to the same work budget. If a proposal increases the actual objective,
`max_backtracking_steps` (0..16) permits halving toward the previous model.
Exhaustion returns failure; no worsening fit is silently accepted. The rounding
allowance is64 binary64 eps times max(1, old objective, new objective).

A separate top-level `execution` declares total calls10..16384 and kernel terms
10..1e9 across all stages, inner solves, polishing and backtracking. The nested
operator execution remains its standalone forward-replay budget; validation
checks it covers known forward adjoint/prediction/full-vector work. Workspace
estimates and the physical/terrain tile domain remain those of the grid operator.
Validation rejects totals below known setup/minimum-stage work: five setup
products plus at least five per stage, with additional full-vector TMI work.
This is a lower bound, not a convergence guarantee; nonzero targets, bounds,
polishing and backtracking can require substantially more. Budgets can stop
execution before convergence and withhold every fitted product.

`history` records accepted actual objectives and epsilon, steps, true-penalty
projected gradients, matrix normalization, proposal inner certificates, polishing,
backtracking fractions, conditions and calls. The inner certificate belongs to the
proposal; the outer certificate uses the accepted model after any backtracking.
Both use half the corresponding objective divided by the local quadratic Frobenius
norm squared. Outer convergence requires its true-penalty gradient and scaled step
tests (the fixed quadratic p2 case can finish after one certified inner solve).
Objective comparisons apply within each fixed-epsilon stage; stage changes reset
the baseline. `path` retains up to eight physical models in parameter order.

The final report includes actual objective terms, effective local model/edge
weights including lambda, physical parameters, exact active-bound flags after
polishing, sensitivity norms, residual QC and a fitted operator request for replay.
The condition upper bound uses local quadratic weights and is not the Hessian of
the nonlinear penalty. `data_rank` remains unknown. p<1 is nonconvex; local/global
minimum guarantees remain false, including after stationarity. Compactness does
not establish unique geology or posterior uncertainty. A symmetric two-body test
shows opposite starts selecting different compact bodies with the same predicted
field, while L2 spreads the model. Signed scalar references, weighted multichannel
fits, contacts, zero sensitivity, bounds, finite-difference gradients and actual
objective/backtracking failures have independent regressions.

## Empirical model reliability and processing stability

Start with the complete portable examples in
`test/data/potential_field_ensemble_example.json` and
`test/data/processing_ensemble_example.json`. Validate before executing:

```python
import json
import baselode.geophysics

with open("test/data/potential_field_ensemble_example.json") as stream:
    request = json.load(stream)
validation = baselode.geophysics.validate_potential_field_ensemble(request)
if validation["state"] == "ok":
    report = baselode.geophysics.run_potential_field_ensemble(request)
```

Model ensembles register one family per request: grid L2, exact TMI or sparse
IRLS. Members share fixed cells, terrain, points, channels, reference, frame and
background. Explicit starts, bounds, priors, regularisation and data may vary.
At most 16 members share equal, non-transferable operator-call/kernel reservations;
known minimum work is checked before execution. Aggregate limits are 12288
parameters, 8192 observations, 8192 edges and 8192 total grid cells. Numerical
failures consume their full reserved quota conservatively; pre-execution
validation failures consume no kernel work. The complete ledger remains visible.

Noise is either explicitly absent or supplied-sigma independent Gaussian with
an explicit PCG64 seed. Noise follows declared channel/point-ID order, irrespective
of observed-record order. Repeated seeds pair scenarios; members are not assumed
independent. Saved standard draws, intended/realised deltas, executed child
requests and NumPy versions support replay without trusting a future generator
version. Each successful model also saves the public fitted-forward replay.

Summaries include physical model means, sample SD, declared linear-interpolated
quantiles and sign counts, plus predicted-field summaries and caller-defined
threshold persistence. Cartesian J also reports amplitude summaries and eligible
mean unit vectors/resultant lengths; an explicit amplitude floor excludes
undefined zero directions. One value has null sample SD. These describe the
chosen scenarios; they do not estimate posterior uncertainty or ore probability.

Processing ensembles accept a shared north-up single-band metre raster, up to
8192 cells and 16 members. Each member selects an identity control or an existing
workflow composed of low/high/band-pass filtering, upward continuation, reduction
to pole or controlled microlevelling. The workflow output must preserve grid,
units and field type. Explicit optional Gaussian noise, full input/workflow
replay, selected products and member outcomes are retained. Shared estimates
cap 128 steps, 2097152 retained cell values and 67108864 FFT-cell steps; these are
work/storage proxies, not wall-time or exact-RSS guarantees.

Inspect `state` and `coverage` before using statistics. Abort stops later members;
collect permits `partial` only after the declared successful-member minimum.
Raster maps additionally need the declared valid-member minimum at each cell.
Missing values stay missing; failed/unknown members never become non-detections.
Maps carry valid counts, requested-member coverage, threshold counts/fractions,
mean/SD/quantiles and caller-margin edge warnings. Continuation variants compare
processed responses at registered XY, not one physical observation height.
Line-aligned geology can vary with the processing choices: persistence is not
a geological classifier.

The mean raster is a derived `field_type=other` product with full member lineage
and no inherited current correction/model state. Its units remain explicit.
UUID history identifiers can differ across replays; scientific arrays, saved
inputs and workflow choices are the reproducible quantities. Input/output JSON
bounds are 16/64MiB; processing lineage permits result depth 40 versus input 32.

Aggregate metadata has65536 model/131072 raster structural budget units: UTF-8
JSON string/key bytes, punctuation and booleans/null count normally; every
numeric scalar costs 32 units. This explicit accounting avoids host-dependent
float spellings. The enclosing JSON payload also has its own byte/node limits.

## Calibrated raw airborne radiometric processing

The complete synthetic request in `test/data/raw_radiometrics_example.json` is
an arithmetic example, not an instrument calibration. Supply the acquisition
spectra and the matching detector calibration to use the same API on a survey:

```python
import json
import baselode.geophysics

with open("test/data/raw_radiometrics_example.json") as stream:
    request = json.load(stream)
validation = baselode.geophysics.validate_raw_radiometrics(request)
if validation["state"] == "ok":
    result = baselode.geophysics.process_raw_radiometrics(request)
    if result["state"] == "ok":
        channels = result["records"][0]["channels"]
        covariance = result["records"][0]["concentration_covariance"]
```

All numerical execution works in core Python; JavaScript has the same native
calculation. This standalone request/report API retains an ordered versioned
correction recipe. The recipe is part of this contract; it is not a raster
`run_workflow` recipe. Full raw spectra remain in `result.request`, and that
request can be executed again. Record IDs and optional metadata preserve joins
to survey coordinates; this API does not guess a CRS or grid the results.

Provide calibration ID, revision, detector/source IDs and an inclusive UTC
acquisition validity interval. UTC dates use `YYYY-MM-DDTHH:MM:SSZ`; validation
checks the acquisition time, allowing historical replay. The explicit raw state
must have an empty applied-correction list. A corrected-state input is rejected
with `needs_input`; no correction is silently applied twice. Any invalid record
withholds the whole corrected batch.

Energy centres follow `offset_keV + gain_keV_per_channel * channel_index` with
zero-based indices. Each supplied K/eU/eTh window selects complete integer bins,
inclusive first and exclusive last. The three windows must be disjoint. Derived
energy edges are reported; no fractional rebinning, energy-drift fitting or
assumed detector windows occur. Main and cosmic monitor live times must be
positive and no greater than their aligned real accumulation interval.

The correction sequence follows the live-time, background, stripping, height
and sensitivity treatment in [IAEA-TECDOC-1363, sections 5.5.3 and 5.5.5–9](https://www-pub.iaea.org/MTCD/Publications/PDF/te_1363_web.pdf).
Counts are normalised by supplied live time. Aircraft calibration background,
cosmic leakage times the independent monitor rate, and a supplied independent
radon estimate are subtracted. No background or pulse dead-time constant is
inferred. The reference-air height generalises the IAEA STP density formula:

```text
h_eff = height_AGL * (pressure / reference_pressure)
                   * (reference_temperature_K / temperature_K)
S(h)  = S0 + (h_eff - h0) * supplied_height_slopes
Q     = diag(exp(mu * (h_eff - h0)) / sensitivity) * inverse(S(h))
[K%, eU_ppm, eTh_ppm] = Q * background_corrected_window_cps
```

Every height-dependent calibration coefficient must use that same declared
air reference. With 273.15K and 101325Pa this is the IAEA STP convention; other
references require coefficients calibrated to them. `S` maps stripped count
rates into observed net windows, with unit diagonal. Off-diagonal height slopes
are supplied explicitly, including zeros. Calibration endpoints, nominal height
and each actual height are checked for response sign and a caller-limited
Frobenius condition estimate/bound. The inverse residual is reported.

The flat, effectively infinite-source exponential height model is bounded to
geometric/effective heights 50..250m and caller-declared calibrated subsets.
Both nominal-height attenuation/amplification and response conditioning have
explicit caller limits. This model does not correct rugged terrain or recover
a detector footprint. Sensitivities convert nominal-height stripped count rates
to K%, equivalent U ppm and equivalent Th ppm. Equivalent values do not verify
secular equilibrium or delineate deep mineralisation.

Conditional covariance uses window counts/live_time², the independent cosmic
monitor's rank-one contribution, and supplied aircraft/radon covariance. A
scale-normalised pivoted semidefinite Cholesky handles zero, rank-one and widely
scaled PSD inputs; nonzero covariance entries must be at least 1e-200 in
magnitude. Positive pivots are retained. A nonpositive roundoff block may be
truncated only within 64 machine epsilons, with rank and actual reconstruction
adjustment retained; the relative reconstruction bound is 512 epsilons. Positive
factors are propagated through the same stripping/height/sensitivity transform,
so mixing-induced covariance and mixed units remain visible.

These are per-record plug-in counting uncertainties conditional on fixed live
times, heights, energy calibration and response coefficients. They exclude
renewal-process dead-time statistics, calibration/height/exposure uncertainty
and cross-record covariance; shared calibration background can correlate
records. They are not confidence intervals or posterior uncertainties. A
zero-count plug-in variance does not imply certainty.

Negative estimates remain visible, with flags for negative stages, low counts,
high dead-time fractions and high relative standard uncertainty. Zero values or
relative ratios exceeding the portable 1e100 bound have null relative uncertainty and explicit flags.
Caller thresholds affect flags, not clipping or pseudocounts. Inspect flags and
the full covariance before using downstream concentration ratios.

Limits: 1..128 records, 4..4096 channels, integer counts 0..1e9 per channel, and
live/real times 0.001..3600s. The joint maximum is tested in both languages.
Input/result bounds are 16/32MiB, 1m/2m JSON nodes and depth 32/33. Aggregate
metadata has 131072 structural units: UTF-8 JSON strings/keys/punctuation and
booleans/null count normally; each numeric scalar costs 32 units.
