# JavaScript Guide

The `baselode` npm package provides data loading, desurveying, 2D strip-log visualisation, and a 3D scene renderer for drillhole and spatial datasets.

**Requires:** Node.js 18+ · peer dependencies: React 18+, Three.js, Plotly, PapaParse

```bash
npm install baselode
```

---

## Spatial extents

`Extent` is the shared bounds-and-CRS primitive for map requests, spatial
filters, and GeoJSON study areas. Import it from the lightweight subpath when
you do not need the rest of Baselode:

```js
import { Extent } from 'baselode/extent';

const area = Extent.fromBbox(
  { west: 120, south: -32, east: 120.5, north: -31.5 },
  'EPSG:4326',
  'study area',
);

const mga = area.toCrs('EPSG:28351');
const [longitude, latitude] = mga.center({ lonlat: true });
const feature = mga.toFeature({ purpose: 'drillhole-filter' });
```

The constructor also accepts named bounds:

```js
const area = new Extent({
  xmin: 120,
  ymin: -32,
  xmax: 120.5,
  ymax: -31.5,
  crs: 4326,
});
```

Bounds and `name` are immutable. `setCrs(crs)` changes only the CRS label and
is chainable; use `toCrs(crs)` when the coordinates must be reprojected. EPSG
strings/numbers and proj4-compatible proj/WKT definitions are accepted.
Built-in definitions cover WGS84, Web Mercator, GDA94, and MGA zones 49–58.
Unknown CRS codes fail with an explicit error.

`toPolygon()`, `toFeature(properties)`, and
`toFeatureCollection(properties)` emit deterministic GeoJSON using the ring
order southwest → southeast → northeast → northwest → southwest.

---

## Peer Dependencies

`baselode` relies on the following peer dependencies, which must be installed in your application:

```bash
npm install react react-dom three three-viewport-gizmo plotly.js-dist-min papaparse
```

Your app also needs `react-dom` to render React components; `baselode` does not import it. `zod` is an optional peer, needed only for the Tool UI entry points: `baselode/tool-ui`, `baselode/tool-ui/registry`, `baselode/tool-ui/contracts` and `baselode/assistant-ui`. `maplibre-gl` (5 or later) is an optional peer, needed only to show the Tool UI map; the app passes it in (see [Map](#map)), and Baselode never imports it.

## 3D sections and slabs

`SectionHelper` provides an orthographic vertical cross-section aligned to X
or Y. `SliceHelper` retains a finite, movable slab around an X or Y plane.
Both operate on a `Baselode3DScene`, retain clipping planes supplied by the
host application, and are mutually exclusive.

```js
import { SectionHelper, SliceHelper } from 'baselode';

const section = new SectionHelper(scene).enable('x', 250);
section.setPosition(275);
section.disable();

const slab = new SliceHelper(scene).enable('y', 500, 25);
slab.setWidth(40);
slab.step(10);
slab.disable();
```

The demo’s Block Model and Drillhole pages include controls for both modes.
Freehand knife-line slicing is intentionally not part of this API yet.

---

## Data Model

The JavaScript package exposes the same [Baselode Open Data Model](/guide/python#data-model) constants as the Python package.

```js
import {
  HOLE_ID, LATITUDE, LONGITUDE, ELEVATION,
  AZIMUTH, DIP, FROM, TO, MID, DEPTH,
  EASTING, NORTHING, CRS,
  BASELODE_DATA_MODEL_DRILL_COLLAR,
  BASELODE_DATA_MODEL_DRILL_SURVEY,
  BASELODE_DATA_MODEL_DRILL_ASSAY,
  DEFAULT_COLUMN_MAP
} from 'baselode';
```

### Column standardization

Like the Python loaders, the JS column utilities normalise source field names to the Baselode data model.

```js
import { standardizeColumns, normalizeFieldName } from 'baselode';

const normalised = standardizeColumns(rawRows);
// e.g. "HoleId" → "hole_id", "RL" → "elevation"
```

---

## Data Loading

### Collars, surveys, and assays

```js
import { loadCollars, loadSurveys, loadAssays, assembleDataset } from 'baselode';

// Accepts a CSV text string or an array of row objects
const collars  = loadCollars(collarsText);
const surveys  = loadSurveys(surveysText);
const assays   = loadAssays(assaysText);

const dataset = assembleDataset({ collars, surveys, assays });
```

### Already-parsed rows

When another decoder has already produced row objects—for example Parquet,
Arrow, LAS, or a database query—pass those rows directly instead of converting
them to CSV:

```js
import {
  parseAssaysFromRows,
  parseStructuralFromRows,
  parseUnifiedDatasetFromRows,
} from 'baselode';

const assays = parseAssaysFromRows(parquetAssayRows);
const structural = parseStructuralFromRows(parquetStructuralRows);
const unified = parseUnifiedDatasetFromRows({
  assayRows: parquetAssayRows,
  structuralRows: parquetStructuralRows,
  geologyRows: parquetGeologyRows,
});
```

Row entry points are synchronous and do not mutate their inputs. They avoid a
rows → CSV → rows round trip and preserve typed extra values. Existing CSV
functions remain available as adapters. Assay CSV scans continue to use
PapaParse incrementally for large files.

The specialized row APIs are `parseAssayHoleIdsFromRows`,
`parseAssayHoleIdsWithAssaysFromRows`, `parseAssayHoleFromRows`,
`parseAssaysFromRows`, `loadAssayFromRows`, `parseSurveyFromRows`,
`parseDrillholesFromRows`, `parseBlockModelFromRows`,
`parseStructuralPointsFromRows`, `parseStructuralIntervalsFromRows`,
`parseStructuralFromRows`, `parseAssayHolesFromRows`,
`parseGeologyFromRows`, `parseUnifiedDatasetFromRows`, and
`parseGeophysicsFromRows`. The higher-level `loadTable`, `loadCollars`,
`loadSurveys`, `loadAssays`, and `loadGeology` APIs also accept row arrays.

### Assay-focused loaders

For large assay CSVs with multiple analyte columns:

```js
import { loadAssayFile, loadAssayHole, buildAssayState } from 'baselode';

// Load metadata (hole IDs + column names) without parsing all rows
const meta = await loadAssayMetadata(csvText);

// Load assay data for a specific hole
const holeData = loadAssayHole(csvText, 'HOLE_001');
```

### Structural data

```js
import { parseStructuralPointsCSV, parseStructuralCSV } from 'baselode';

const structuralPoints = parseStructuralPointsCSV(csvText);
// Returns an array of { hole_id, depth, dip, azimuth, alpha, beta, comments }
```

### Block model

```js
import { parseBlockModelCSV, getBlockStats, filterBlocks } from 'baselode';

const blocks = parseBlockModelCSV(csvText);
const stats  = getBlockStats(blocks, 'au_ppm');
const subset = filterBlocks(blocks, { property: 'au_ppm', min: 1.0 });
```

For the grid-aware primitive (sub-blocking, validation, aggregation, tonnage, diff) see [Block models](#block-models) below.

### Polygonal grade blocks

Grade blocks are closed polyhedral meshes — grade shells, geologic domains, or any volumetric solid defined by triangulated vertices.  They are loaded from a structured JSON format:

```js
import { loadGradeBlocksFromJson, addGradeBlocksToScene } from 'baselode';

// Parse and validate the JSON (accepts a parsed object or a JSON string)
const blockSet = loadGradeBlocksFromJson(json);

// Render into an existing THREE.Scene (e.g. from Baselode3DScene)
const group = addGradeBlocksToScene(scene.scene, blockSet);
// Returns a THREE.Group whose children are one THREE.Mesh per block
```

#### JSON schema (version `"1.0"`)

```json
{
  "schema_version": "1.0",
  "units": "m",
  "blocks": [
    {
      "id": "HG",
      "name": "High grade",
      "vertices": [[0,0,0], [10,0,0], [10,10,0], [0,10,0],
                   [0,0,5], [10,0,5], [10,10,5], [0,10,5]],
      "triangles": [[0,1,2],[0,2,3], [4,5,6],[4,6,7],
                    [0,1,5],[0,5,4], [1,2,6],[1,6,5],
                    [2,3,7],[2,7,6], [3,0,4],[3,4,7]],
      "attributes": { "grade_class": "HG", "au_ppm": 4.2 },
      "material": { "color": "#B02020", "opacity": 1.0 }
    }
  ]
}
```

| Field | Required | Description |
|---|---|---|
| `schema_version` | yes | Must be `"1.0"` |
| `units` | no | Coordinate units string (e.g. `"m"`) |
| `blocks[].id` | yes | Unique identifier |
| `blocks[].name` | yes | Display name |
| `blocks[].vertices` | yes | `[[x,y,z], ...]` array of 3-D vertex positions |
| `blocks[].triangles` | yes | `[[i,j,k], ...]` zero-based triangle index triples |
| `blocks[].attributes` | no | Arbitrary key-value metadata shown in selection panel |
| `blocks[].material.color` | no | CSS hex colour (default `#888888`) |
| `blocks[].material.opacity` | no | 0–1 opacity (default `1.0`) |

### Unified dataset (assays + structural)

```js
import { parseUnifiedDataset } from 'baselode';

const unified = parseUnifiedDataset(assaysCsvText, structuralCsvText);
// Returns a combined array with a `_source` tag ('assay' | 'structural')
```

---

## Desurveying

### Canonical minimum-curvature desurvey

```js
import { minimumCurvatureDesurvey } from 'baselode';

const traces = minimumCurvatureDesurvey(
  [{ hole_id: 'DH001', easting: 500000, northing: 6900000, elevation: 300 }],
  [
    { hole_id: 'DH001', depth: 0, azimuth: 90, dip: -60 },
    { hole_id: 'DH001', depth: 100, azimuth: 90, dip: -60 }
  ],
  { step: 1 }
);
// Flat trace rows with x/y/z scene aliases plus easting/northing/elevation.
// X is east, Y is north, and elevation is +Z up.
```

### Low-level desurvey methods

```js
import {
  minimumCurvatureDesurvey,
  tangentialDesurvey,
  balancedTangentialDesurvey,
  midpointTangentialDesurvey,
  buildTraces
} from 'baselode';

// minimumCurvatureDesurvey is the industry standard (default);
// midpointTangentialDesurvey is Vulcan's default "Tangent" for like-for-like comparisons.
const trace = minimumCurvatureDesurvey(collarRows, surveyRows, { step: 1.0 });
```

Every trace starts at the collar (`md = 0`): a first station below the collar has its orientation extended straight up, matching Vulcan / Surpac and the Python package.

```js
```

### Attaching assay positions to 3D traces

```js
import { attachAssayPositions } from 'baselode';

const assaysWithXYZ = attachAssayPositions(assayRows, traces);
// Adds { x, y, z } to each assay row by interpolating the trace
```

### Interpolating the trace at arbitrary depths

```js
import { interpolateTrajectory } from 'baselode';

const positions = interpolateTrajectory(traces, { 'DH001': [47.3, 52.1] });
// → [
//   { hole_id: 'DH001', depth: 47.3, x, y, z, azimuth, dip },
//   { hole_id: 'DH001', depth: 52.1, x, y, z, azimuth, dip },
// ]
```

Linear interpolation per coordinate.  Mirrors the Python `interpolate_trajectory`.  `depths` accepts a number, `number[]`, `{hole_id: [...]}`, or `[{hole_id, depth}, ...]`.  Out-of-range depths (and unknown holes) return rows with `null` in every output field except `hole_id` and `depth`.

---

## DrillholeSet — the composition root {#drillholeset-the-composition-root}

`DrillholeSet` bundles collar + survey + N named interval tables into one object, mirroring the Python class.  Methods delegate to the existing function-based API.

```js
import { DrillholeSet } from 'baselode';

const db = new DrillholeSet(collarRows, surveyRows, {
  crs: 'EPSG:32750',
  project: 'goldfields-2026',
});

db.addTable('assay', assayRows)
  .addTable('geology', lithoRows, 'litho');

const report = db.validate();
const traces = db.desurvey({ method: 'minimum_curvature', step: 1 });
```

OMF export (`db.to_omf` in Python) is intentionally Python-only; the JS class focuses on the in-memory validate/desurvey path.

---

## Database validation

`validateDrillholeDb` mirrors the Python validator, returning a structured `{ summary, issues }` report covering every check in one pass.

```js
import {
  validateDrillholeDb,
  fixSingleStationSurveys,
  normalizeAzimuth,
  dropOrphanIntervals,
  swapInvertedIntervals,
  replaceBelowDetectionLimit,
} from 'baselode';

const report = validateDrillholeDb({
  collar: collarRows,
  survey: surveyRows,
  intervalTables: { assay: assayRows, geology: lithoRows },
});

const errors = report.issues.filter((issue) => issue.severity === 'error');
```

Checks covered (severity, what triggers): `duplicate_hole_ids` (error), `survey_null_orientation` (error — a row's depth / azimuth / dip is null or non-numeric, so desurvey ignores it), `survey_no_usable_stations` (warning — a hole has no usable row and drops out of the desurvey), `single_station_surveys` (warning, usable rows only), `azimuth_range` / `dip_range` (error), `orphan_intervals` (error), `negative_lengths` (error), `intervals_beyond_max_depth` (warning), `interval_gaps` (info), `interval_overlaps` (warning), `below_detection_limit` (info).

### Fix helpers

```js
const surveyUsable   = dropUnusableSurveyRows(surveyRows);            // null / non-numeric depth, azimuth, dip
const { survey: surveyRebuilt, report } = synthesiseCollarStation(surveyUsable, collarRows);  // collar station for holes with none
const surveyFixed    = fixSingleStationSurveys(surveyRebuilt, collarRows);
const surveyWrapped  = normalizeAzimuth(surveyRows);  // 360 → 0, -30 → 330, idempotent
const assaysMatched  = dropOrphanIntervals(assayRows, collarRows);
const assaysSwapped  = swapInvertedIntervals(assayRows);  // fixes to<from typos
const assaysClean    = replaceBelowDetectionLimit(assayRows, { columns: ['au_ppm'] });
```

All helpers return new arrays — the source rows are untouched.

To treat `azimuth = 360` as valid without normalizing first, pass `allowFullCircle: true`:

```js
const report = validateDrillholeDb({ collar, survey }, { allowFullCircle: true });
```

---

## Interval algebra

Pure from-to primitives that mirror the Python `baselode.drill.intervals` module.  Each function takes an array of row objects keyed by `hole_id`, `from`, `to` — the same shape your loaders already produce.

```js
import {
  intervalLength,
  fromToMidpoints,
  detectGaps,
  detectOverlaps,
  splitAt,
  clip,
  mergeTables,
} from 'baselode';
```

### QC checks: gaps and overlaps

```js
const gaps     = detectGaps(assayRows, { minGap: 0.5 });
const overlaps = detectOverlaps(assayRows);
// gaps:     [{ hole_id, from, to, length }, ...]
// overlaps: [{ hole_id, from, to, length, first_index, second_index }, ...]
```

`first_index` / `second_index` are positional indices into the input array.

### Splitting at boundaries

```js
// per-hole boundaries
const splitByHole = splitAt(assayRows, { DH001: [12.5, 47.0] });

// or as a row array (handy when the boundaries come straight from a CSV)
const splitByRows = splitAt(assayRows, [
  { hole_id: 'DH001', depth: 12.5 },
  { hole_id: 'DH001', depth: 47.0 },
]);

// or broadcast a single list to every hole
const splitAll = splitAt(assayRows, [50, 100]);
```

Each straddling row is replaced by sub-intervals that inherit all other fields.

### Clipping to a depth window

```js
const top200m = clip(assayRows, 0, 200);
```

Intervals entirely outside `[fromDepth, toDepth]` are dropped; straddling intervals are pulled to the boundary.  Pass `null` for either bound to disable that side.

### Merging interval tables onto a common support

```js
const merged = mergeTables({ assay: assayRows, litho: lithoRows });
// each row: { hole_id, from, to, assay_<col>, ..., litho_<col>, ... }
```

The first table in the object is the "left" — only depth ranges it covers appear in the output.  Each subsequent table's columns are looked up at the sub-interval midpoint and prefixed by table name (or `null` when no covering row exists).

### Per-row helpers

```js
const lengths = intervalLength(assayRows);    // number[]
const mids    = fromToMidpoints(assayRows);   // number[]
```

---

## Block models

The block model primitive mirrors `baselode.blockmodel` in Python: a **grid definition** plus a **blocks table**, with sub-blocking built in.  The definition fixes a *base block* size; every block spans a whole number of base blocks per axis.  JS keeps it as plain objects and functions over `{ definition, blocks }`.

```js
import {
  createBlockModelDefinition, blockModelDefinitionFromDict,
  createBlockModel, validateBlockModel,
  regularizeBlocks, aggregateToParentBlocks,
  findBlockAt, sampleBlocksAt,
  blockModelTonnage, gradeTonnage, diffBlockModels,
} from 'baselode';

const definition = createBlockModelDefinition({
  origin: [500000, 6900000, 290],   // world coords of the grid's minimum corner
  blockSize: [5, 5, 5],             // base (sub-)block size
  nBlocks: [10, 8, 6],              // extent in base blocks
  parentSize: [2, 2, 2],            // parent = 2x2x2 base blocks
  rotation: { azimuth: 30 },        // bearing of the grid y axis; dip / plunge optional
  crs: 'EPSG:32750',
});
// or from the JSON Python writes (BlockModel.save -> *_meta.json), or legacy metadata:
// const definition = blockModelDefinitionFromDict(metaJson);

const { data } = await parseBlockModelCSV(csvFile);
const model = createBlockModel({ definition, blocks: data });   // derives i/j/k/ni/nj/nk from x/y/z/dx/dy/dz (or vice versa)
```

### Grid geometry

```js
import { indexToWorld, worldToIndex, blockModelBounds, blockModelCorners, blockModelDefinitionToDict } from 'baselode';

indexToWorld(definition, 2, 4, 2, 2, 2, 2);          // centroid of a 2x2x2 block
worldToIndex(definition, 500010, 6900010, 292.5);   // base cell under a point
blockModelBounds(definition);                        // axis-aligned world bbox of the rotated grid
blockModelDefinitionToDict(definition);              // same JSON shape as Python's to_dict()
```

Rotation is `azimuth` (bearing of the grid y axis, clockwise from north), `dip` (tilts the y axis down) and `plunge` (tilts the x axis down), applied plunge → dip → azimuth — identical to Python.

### Validation and operations

```js
const report = validateBlockModel(model);   // { summary: {error, warning, info}, issues: [...] }
// checks: alignment, index_consistency, within_grid, overlap, duplicate_index, nan_centre (errors); parent_containment (warning)

const fine    = regularizeBlocks(model);                                   // every block -> base blocks
const parents = aggregateToParentBlocks(model, { densityKey: 'density' }); // mass-weighted means, majority for categoricals
parents.blocks[0].fill_fraction;                                           // covered fraction of the parent

findBlockAt(model, 500010, 6900010, 292.5);                                // row index or -1
sampleBlocksAt(model, [[500010, 6900010, 292.5]], { attributes: ['grade'] });

blockModelTonnage(model, { densityKey: 'density' });
gradeTonnage(model, 'grade', [0, 0.5, 1.0], { densityKey: 'density' });   // [{cutoff, n_blocks, volume, tonnes, grade, metal}]
diffBlockModels(modelA, modelB);                                           // { summary, cells } on the shared base grid
```

Per-column aggregation rules (`aggregations: { flag: 'sum', rock: 'first' }`) accept `'mean' | 'sum' | 'min' | 'max' | 'majority' | 'first'` or a `(values, weights) => value` function.  The density column is always volume-weighted so parent tonnage equals sub-block tonnage, and `blockModelTonnage` / `gradeTonnage` honour `fill_fraction` on aggregated models.

The shared fixture `test/data/blockmodel/demo_subblocked.csv` and its Python-computed `blockmodel_reference.json` are asserted from both test suites, so the two implementations agree to floating-point precision.

## 3D Interpolation Volumes

`baselode` ships a small GPU-rendered IDW (inverse-distance-weighted) interpolation volume — the kind of "fuzzy 3D heatmap" you want for a quick look at how a drilling attribute (Au grade, alteration index, anything numeric) varies between sample points before committing to a full block model.

The stack composes four primitives so each piece is reusable on its own:

| Piece | What it does |
|---|---|
| `buildInterpSamplesFromAssays(rows, attribute)` | Convert assay-interval rows (with desurveyed `x/y/z` or collar-vertical fallback) into `{ id, x, y, z, value }` sample points |
| `computeVolumeBounds(points, padding)` | Auto-compute an axis-aligned bbox from a sample set, with optional uniform world-unit padding |
| `IDWSampler(samples, opts)` | Pure scalar-field sampler: `getValueAt(x, y, z)` returns the IDW-interpolated value.  Backed by `SpatialHash3D` for fast radius queries |
| `buildVoxelGrid(sampler, bounds, dims)` | Walk the sampler across a regular voxel grid; returns `{ values: Float32Array, nodataMask: Uint8Array, dims, voxelSize, bounds }` |
| `IDWVolumeRenderer` | Three.js shader-based volume renderer; uploads the voxel grid as a `Data3DTexture` and ray-marches it inside a bounding box |
| `IDWVolumeLayer` | One-call wrapper that does all of the above and exposes a `Three.Object3D` for the scene |

### Single-call workflow

```js
import {
  IDWVolumeLayer,
  buildInterpSamplesFromAssays,
} from 'baselode';

const samples = buildInterpSamplesFromAssays(assayRowsWithPositions, 'au_ppm');

const layer = new IDWVolumeLayer({
  samples,
  idw:        { power: 2, searchRadius: 60, maxNeighbors: 8 },
  grid:       { dims: [64, 64, 64] },   // or { voxelSize: [10, 10, 10] }
  displayMin: 0,
  displayMax: 5,
  opacity:    0.6,
  threshold:  0.15,   // normalised [0,1] cutoff; null disables
  blockMode:  true,   // crisp voxel-blocks vs smooth trilinear blend
});

await layer.rebuild();
scene.add(layer.object3D);

// Display-only knobs — no rebuild required
layer.setOpacity(0.4);
layer.setThreshold(0.3);
layer.setBlockMode(false);

// Axis-aligned slice planes (per-axis bounds in [0,1] box-local space)
layer.setClipBounds([0, 0, 0], [1, 1, 0.6]);  // slice off the top 40% of Z

// Cleanup
scene.remove(layer.object3D);
layer.dispose();
```

### How the rendering works

`IDWVolumeRenderer` ray-marches a Three.js box mesh in a custom GLSL 3 fragment shader.  Each ray:

- Intersects the AABB clipped to the current `[uClipMin, uClipMax]` sub-box.
- Steps through the volume (default 64–96 samples per ray).
- Samples a `Data3DTexture` at each step.  `blockMode=true` snaps to voxel centres for the crisp block-model look; `false` lets the GPU's trilinear filter smooth between voxels.
- Composites front-to-back with the active transfer function (blue→red by default; override via `colorLow` / `colorHigh`).
- Writes `gl_FragDepth` at the first significant ray hit, so opaque objects placed inside the volume (sample-point markers, drillhole traces, etc.) get correctly occluded when they sit behind the visible voxel surface and stay visible when they sit in front.

### Performance guidance

`buildVoxelGrid` runs an `async` build that yields to the event loop every 4096 voxels by default — UIs stay responsive while a grid evaluates.  Pass `{ sync: true }` from inside a Web Worker.

Memory cost (`Float32` values + `Uint8` no-data mask):

| Grid | Bytes | Notes |
|---|---|---|
| 32³ | ~165 KB | Quick preview |
| 64³ | ~1.3 MB | Comfortable for routine viewing |
| 128³ | ~10 MB | Good for hi-detail; rebuild is noticeable |
| 256³ | ~85 MB | Use with care |

Cancellation tokens are honoured (`{ cancellationToken: { cancelled: false } }`) so an in-flight rebuild can be aborted when the user nudges a parameter.

### Comparison to a full block-model estimator

This is a **visualisation primitive**, not a resource estimator.  Use it when you want to look at the field; reach for kriging / pyGSLIB when you need to report it.

| | `IDWVolumeLayer` | `BlockModel` |
|---|---|---|
| Run on the fly | ✓ | ✗ (pre-computed CSV) |
| Tweakable interactively (power / radius / threshold) | ✓ | ✗ |
| Anisotropic / geological-domain aware | ✗ | ✓ |
| Estimator validation / variography | ✗ | ✓ (via external tools) |
| Memory footprint | <100 MB | scales with rows |

---

## Compositing

`compositeIntervals` mirrors the Python `composite_intervals` soft + hard boundary modes.  True-thickness compositing is **Python-only** because it needs a desurveyed trace; for browser-side workflows that need true-thickness, do the composite step server-side and ship the result to the client.

```js
import { compositeIntervals } from 'baselode';

// Soft mode (default): fixed-length bins across each hole, length-weighted average
const composites = compositeIntervals(assayRows, 'au_ppm', { length: 2 });

// Hard-boundary by domain — composites reset at every change in the boundary column
const byLitho = compositeIntervals(assayRows, 'au_ppm', {
  length: 2,
  mode: 'hard',
  boundaryCol: 'lithology',
  residual: 'distribute',  // or 'discard' (default) / 'add_to_previous'
});
```

Options:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `length` | `number` | `1` | Composite length (must be a positive finite number) |
| `method` | `'average' \| 'sum'` | `'average'` | Length-weighted average or sum |
| `mode` | `'soft' \| 'hard'` | `'soft'` | Boundary handling |
| `boundaryCol` | `string` | — | Domain column for hard mode (required when `mode === 'hard'`) |
| `residual` | `'discard' \| 'add_to_previous' \| 'distribute'` | `'discard'` | Tail-of-domain handling for hard mode |
| `fromCol` / `toCol` / `holeCol` | `string` | `'from'` / `'to'` / `'hole_id'` | Column-name overrides |

Both `length` and `method` are validated up front — passing `0`, `NaN` or `Infinity` for `length`, or an unknown `method`, throws with a clear message.

---

## Visualization

### Column classification

`baselode` classifies columns automatically for the strip-log renderer:

```js
import { classifyColumns, DISPLAY_NUMERIC, DISPLAY_CATEGORICAL, DISPLAY_COMMENT, DISPLAY_TADPOLE } from 'baselode';

const classification = classifyColumns(rows);
// Returns { colName: DISPLAY_NUMERIC | DISPLAY_CATEGORICAL | DISPLAY_COMMENT | DISPLAY_TADPOLE | DISPLAY_HIDDEN }
```

### 2D strip log (Plotly)

![2D multi-track strip logs](/screenshots/v0.1.68-striplogs.png)

```js
import { buildIntervalPoints, buildPlotConfig, getChartOptions, defaultChartType } from 'baselode';

const points     = buildIntervalPoints(holeRows, 'au_ppm');
const chartType  = defaultChartType('au_ppm', holeRows);
const config     = buildPlotConfig(points, 'au_ppm', { chartType });

Plotly.newPlot('container', config.data, config.layout);
```

#### Numeric chart types

Numeric tracks support `bar`, `markers`, `markers+line`, `line`,
`colored-line` (value-graded markers), `multi-line` / `multi-stacked`
(several assays in one track), plus five specialist displays:

| Chart type | Display |
|---|---|
| `filled-line` | Line with the area between the curve and x = 0 shaded in the series colour |
| `step-line` | One vertex pair per interval — blocked/composited assays render their true extents |
| `heat-strip` | Full-track-width bars coloured by value on the assay ramp, with a slim colour bar |
| `two-curve` | Two curves with the band between them shaded, flipping colour at each crossover |
| `composition` | Divided horizontal stacked bars per interval — components as fractions of their sum |

`two-curve` and `composition` are multi-property chart types: like
`multi-line` / `multi-stacked` they consume the multi-property selection
(TracePlot's assay multi-select, `multiProps` in the tool-ui schema) and route
through `buildPlotConfig`'s `series` option. `two-curve` uses the first two
selected series (extras are ignored; fewer than two renders an empty track);
`composition` stacks every selection.

The other display types each offer an alternative chart type in the same
dropdowns: categorical columns add `point-log`, comment columns add
`annotations`, and structural (tadpole) tracks add `dip-azimuth` — all backed
by the structural builders below.

Pass `logScale: true` to put the value axis on a log scale (applies to `bar`,
`markers`, `markers+line`, `line`, `filled-line` and `step-line`; ignored for
other chart types):

```js
const config = buildPlotConfig({
  points,
  isCategorical: false,
  property: 'au_ppm',
  chartType: 'step-line',
  logScale: true,
});
```

#### Two-curve fill (cross-plot track)

The low-level `buildTwoCurveFillConfig` builder (the `two-curve` chart type
uses the same implementation) overlays two numeric curves and shades the
region between them, flipping colour exactly at each crossover — the classic
neutron–density display:

```js
import { buildTwoCurveFillConfig } from 'baselode';

const config = buildTwoCurveFillConfig({
  hole,                      // { id, points: [...] }
  propertyA: 'density',
  propertyB: 'neutron',
  colorA: '#e15759',         // optional; defaults to commodity colour / colorway
  colorB: '#4e79a7',
  logScale: false,
});
```

Where A > B the band is colour A at alpha 0.4; where B > A it is colour B.

#### Percent-composition track

`buildCompositionConfig` (the low-level API behind the `composition` chart
type) renders divided horizontal stacked bars per interval (e.g.
sand/silt/clay fractions):

```js
import { buildCompositionConfig } from 'baselode';

const config = buildCompositionConfig({
  hole,
  properties: ['sand', 'silt', 'clay'],  // stack + legend order
  normalize: true,                       // fractions of each interval's sum (default)
});
```

With `normalize` the x-axis is fixed to [0, 1], titled "Fraction" and formatted
as percentages. Intervals whose components are all null/zero are skipped;
negative values are clamped to 0 for the bar while the raw value stays in the
hover.

#### Structural logs

Beyond the tadpole log, three structural track builders are available. Each
also backs a chart type in the strip-log dropdowns: `point-log` (categorical
columns), `annotations` (comment columns) and `dip-azimuth` (structural
tracks).

```js
import {
  buildPointLogConfig,
  buildDepthAnnotationsConfig,
  buildDipAzimuthConfig,
  alphaBetaToDipAzimuth,
} from 'baselode';

// Categorical point measurements: one x slot / colour / symbol per category.
const pointLog = buildPointLogConfig({ rows: structuralRows, categoryKey: 'defect' });

// Depth-pinned free text (truncated to ~40 chars, full text in hover).
const annotations = buildDepthAnnotationsConfig({ rows: structuralRows, textKey: 'comments' });

// Split dip / azimuth tracks: dip fixed [0, 90], azimuth fixed [0, 360].
const dipAzimuth = buildDipAzimuthConfig({ rows: structuralRows, colorBy: 'defect' });

// Oriented-core alpha/beta → true dip / dip direction (scalars or arrays).
const { dip, dipDirection } = alphaBetaToDipAzimuth(-60, 45, 30, 120);
```

`alphaBetaToDipAzimuth` follows the survey convention (`holeDip` negative =
downward); `beta` is measured clockwise looking downhole from the bottom-of-hole
line, or from north for near-vertical holes. The implementation is
reference-tested against the Python `alpha_beta_to_dip_azimuth`.

### React component — TracePlot

`TracePlot` renders a complete multi-track Plotly strip log for a single hole.

```jsx
import { TracePlot } from 'baselode';

<TracePlot
  rows={holeRows}
  properties={['au_ppm', 'lithology', 'alpha']}
/>
```

`TracePlot` also accepts an optional `propertyMeta` map
(`{ [property]: { label?, unit?, sourceAttribute? } }`). When the selected
property has an entry, its unit / source attribute are folded into the axis
title, hover tooltip and property dropdown — e.g. a column keyed `Au` renders
as `Au (ppm)` — while selection and `onConfigChange` keep using the bare
property key.

### React hook — useDrillholeTraceGrid

For building full drill-hole comparison grids:

```jsx
import { useDrillholeTraceGrid } from 'baselode';

function MyGrid({ holes, selectedProperty }) {
  const { plots } = useDrillholeTraceGrid({ holes, property: selectedProperty });
  return <div className="grid">{plots.map(p => <TracePlot key={p.holeId} {...p} />)}</div>;
}
```

### Tool UI

Baselode publishes the complete contract needed to render structured
visualisation results in a new assistant-ui chat. The package owns the schemas,
React components, canonical tool names, state handling, and assistant-ui
renderer registration; applications only need to align their backend tool
names and return the documented JSON result.

```bash
npm install baselode @assistant-ui/react @assistant-ui/react-ai-sdk zod
```

Baselode requires `zod` 4.6.6 or later as a peer dependency (earlier
releases are affected by GHSA-mrhx-c7xc-m3w5).

`baselode/assistant-ui` and `baselode/tool-ui` are client entries. Import them
from a client component and import the stylesheet once. Server-only code should
use the SSR-safe `baselode/tool-ui/contracts` entry.

#### Register the renderer toolkit

The adapter uses assistant-ui's current `defineToolkit`/`Tools` contract. It
creates renderer-only `backend` entries: your chat backend still owns tool
execution and the returned result. For the tool descriptions and parameters,
see [Tool definitions for the model](#tool-definitions-for-the-model).

```jsx
'use client';

import {
  AssistantRuntimeProvider,
  Tools,
  useAui,
} from '@assistant-ui/react';
import { AssistantChatTransport, useChatRuntime } from '@assistant-ui/react-ai-sdk';
import { createBaselodeAssistantUiToolkit } from 'baselode/assistant-ui';
import 'baselode/tool-ui/style.css';

const baselodeToolkit = createBaselodeAssistantUiToolkit({
  // Map primitive kinds to the exact tool names emitted by your backend.
  // Omit this option if the backend uses Baselode's canonical names.
  toolNames: {
    'strip-log': 'show_strip_log',
    'scatter-plot': 'plot_assays',
  },
  onEvent(event) {
    // Every widget interaction arrives here with kind, toolName, toolCallId,
    // type and payload (see "Tool UI events" below).
    console.log(event);
  },
});

export default function App() {
  const runtime = useChatRuntime({
    transport: new AssistantChatTransport({ api: '/api/chat' }),
  });
  const aui = useAui({ tools: Tools({ toolkit: baselodeToolkit }) });

  return (
    <AssistantRuntimeProvider runtime={runtime} aui={aui}>
      {/* assistant-ui thread */}
    </AssistantRuntimeProvider>
  );
}
```

The canonical names are `baselode_strip_log`, `baselode_strip_log_grid`, `baselode_3d_scene`,
`baselode_scatter_plot`, `baselode_histogram_plot`, `baselode_box_plot`,
`baselode_violin_plot`, `baselode_ternary_plot`,
`baselode_geophysics_raster` and `baselode_map`. Alias only the primitives
your backend names differently. Names must be unique.

By default the adapter validates `part.result`. Use `payloadSource: 'args'` only
when a frontend tool puts the complete visualisation payload in its arguments.
It renders accessible states for running, approval-required, incomplete,
backend error, empty, invalid, and component-render failures. A custom
`renderState` or `onRenderError` can integrate those states with application
chrome. Invalid payloads retain their Zod issue paths under “Contract details”.

#### Return a schema-valid result

For example, `show_strip_log` should return this compact JSON object as its tool
result (not nest it under another `data` or `result` property):

```js
{
  id: 'strip-log-BLDD001',
  hole: {
    id: 'BLDD001',
    points: [
      { from: 0, to: 12, au_ppm: 0.11, lithology: 'SAP' },
      { from: 12, to: 24, au_ppm: 0.35, lithology: 'BAS' },
    ],
  },
  tracks: [
    { property: 'au_ppm', label: 'Au ppm', displayType: 'numeric' },
    { property: 'lithology', label: 'Lithology', displayType: 'categorical' },
  ],
}
```

Backend code can validate results without evaluating the browser-only React,
Plotly, and Three.js implementations:

```js
import {
  BASELODE_TOOL_UI_SCHEMA_CONTRACTS,
  BASELODE_TOOL_UI_TOOL_NAMES,
  getBaselodeToolUiSchemaContractByToolName,
  parseBaselodeToolUiResult,
} from 'baselode/tool-ui/contracts';

const parsed = parseBaselodeToolUiResult('strip-log', toolResult);
if (!parsed.success) {
  throw parsed.error; // Includes precise property paths and messages.
}
```

Each registry record exposes `kind`, `toolName`, `schema`, `callbacks`,
`styles`, and `peerDependencies`. The browser entry
`baselode/tool-ui` adds the corresponding `Component` and exports the same
registry as `BASELODE_TOOL_UI_CONTRACTS`, which is useful when integrating a
framework other than assistant-ui.

In that registry the 3D scene, geophysics raster and map components load on first render, so an app that only renders 2D plot results never downloads three.js. `BaselodeMapToolUI` from `baselode/tool-ui` loads the same way. They suspend inside their own `Suspense` boundary and reserve their `height` while loading. Import `Baselode3DSceneToolUI` or `BaselodeGeophysicsRasterToolUI` directly to load them up front.

Import the registry from `baselode/tool-ui/registry` when an app renders results only through it. That entry leaves out the direct component exports, so three.js is fetched only when a 3D result is rendered, provided the app keeps dynamic imports as separate chunks: native ES modules, or a bundler with code splitting (Vite and Rollup by default; esbuild with `splitting: true`). A single-file bundle inlines three.js. `baselode/tool-ui` re-exports `Baselode3DSceneToolUI`, which some bundlers and unbundled loaders fetch eagerly.

#### Without React: mount a widget

`baselode/tool-ui/mount` draws a result into any DOM element, for Vue,
Svelte, Angular or plain JavaScript pages. React and react-dom still run
underneath, so install them, but the page writes no React:

```bash
npm install baselode react react-dom plotly.js-dist-min zod
# and three three-viewport-gizmo for the 3D scene, maplibre-gl for the map
```

```js
import 'baselode/tool-ui/style.css';
import { mountBaselodeToolUi, describeBaselodeToolUiEvent } from 'baselode/tool-ui/mount';

const widget = mountBaselodeToolUi(document.getElementById('chart'), 'scatter-plot', toolResult, {
  theme: 'auto',               // or 'light' / 'dark'
  toolCallId: call.id,         // reported on events
  onEvent: (event) => sendToModel(describeBaselodeToolUiEvent(event)),
});

widget.update(nextResult);     // new data; options passed here merge over the current ones
widget.setOptions({ theme: 'dark' }); // theme or handlers only: keeps zoom, tracks and camera
widget.unmount();              // remove it and free the chart or 3D scene
```

`mountBaselodeToolUi` checks the result the same way the assistant-ui
toolkit does: an invalid or empty result shows the same state card, listing
the problems, rather than throwing. It throws only for a missing element,
an unknown kind or an unknown option. Events have the same shape as the
toolkit's `onEvent`. A result with a different `id` starts the widget
afresh. `update` with the same content changes nothing the user set;
changed content redraws as any new result does (charts keep their zoom,
while a strip log resets its tracks and a 3D scene reframes). Use
`setOptions` for theme or handler changes. `widgetProps` sets props for
every result of a kind, such as `{ map: { basemap: 'none' } }`
(see "Map").

The entry adds about 55 kB gzipped of Baselode code, shared with
`baselode/tool-ui/registry` and `baselode/assistant-ui`. The 3D scene, the
raster viewer and the map load only when a result of that kind is mounted. Plotly,
React and react-dom are peer dependencies the page provides.

#### Tool UI events

Widgets report what the user does through callback props, listed in each registry record's `callbacks`. The assistant-ui toolkit passes every one to `onEvent` as `{ type, kind, toolName, toolCallId, payload }`, and to a per-kind callback in its `callbacks` option.

| Widget | Callback | Event type | Payload |
|---|---|---|---|
| Strip log | `onPropertyChange` | `property-change` | `{ trackId, property, displayType, chartType }` |
| Strip log | `onTrackChange` | `track-change` | the updated track |
| Strip log | `onIntervalClick` | `interval-click` | `{ trackId, property, value, from, to }` |
| Strip log | `onDepthRangeChange` | `depth-range-change` | `{ trackId, depthRange }` |
| Geophysics raster | `onViewChange` | `view-change` | `{ palette, reversePalette, stretch, clipRange, hillshade }` |
| 3D scene | `onHoleClick` | `hole-click` | `{ holeId, project, md, point }`; `md` is the measured depth at the clicked point, or null |
| 3D scene | `onStructureClick` | `structure-click` | `{ hole_id, depth, structure_type, dip, azimuth, comments }` |
| 3D scene | `onBlockClick` | `block-click` | `{ block }`, the block row as drawn |
| Map | `onFeatureClick` | `feature-click` | `{ id, label, properties, geometryType, longitude, latitude }`; `id` is the feature's position in `data.features` when it has none, and `longitude` and `latitude` are where the user clicked |
| Scatter, histogram, box, violin, ternary | `onPointClick` | `point-click` | `{ rowIndexes, rows, trace }`; `trace` is null when the click covers several series |
| Scatter, histogram, ternary | `onSelectionChange` | `selection-change` | `{ rowIndexes, rows }`, empty when the selection is cleared |

Chart events name rows by their index in the result's `rows`, and include the rows themselves. A chart whose host listens for clicks (an `onPointClick` callback, or the toolkit's `onEvent`) hovers the closest point instead of the Baselode templates' unified hover, so a click reports the point, bar or box under the cursor. Clicking a histogram bar reports every row in the bar; clicking a box or violin body reports every row of that group, and clicking an outlier reports that row. Box and lasso selection use the Plotly mode bar's select tools, which the Baselode templates hide: a scatter, histogram or ternary chart shows them when its host listens for selections, and the result needs `showModeBar: true` for the mode bar to appear at all. Box and violin plots report clicks only, because Plotly can select their points only when every point is drawn.

`describeBaselodeToolUiEvent(event)` (from `baselode/tool-ui`, `baselode/tool-ui/registry`, `baselode/tool-ui/contracts` and `baselode/assistant-ui`) turns an event into a short sentence for a follow-up message to the model, such as "The user clicked drillhole DH1 at 42.5 m measured depth.", or returns null for events it can't describe:

```js
onEvent(event) {
  const message = describeBaselodeToolUiEvent(event);
  if (message) sendFollowUp(message); // your app decides when to tell the model
},
```

Numeric tracks accept `bar`, `markers`, `line`, `markers+line`, `heat-strip`
and the multi-property `multi-line`, `multi-stacked`, `two-curve` and
`composition`. `logScale: true` applies to `bar`, `markers`, `line`,
`markers+line` and `two-curve` tracks. For steps or shading use
`line` with `stepped: true` or `fillArea: true`; the older `filled-line`,
`step-line` and `colored-line` values still validate but draw a plain line.
Categorical tracks accept `point-log` as an alternative to the bands, and
`usePatterns: true` to hatch the bands with the built-in lithology pattern map.

#### Tool definitions for the model

`getBaselodeToolDefinitions()` gives one definition per widget: `kind`, tool
`name`, a `description` of what the widget shows and when to use it, and
`inputSchema`, the JSON Schema of the visualisation payload with a description
on every field. It comes from the SSR-safe `baselode/tool-ui/contracts` entry,
so backend code can use it. Python backends get the same definitions, plus payload builders and
checks, from `baselode.tool_ui` (see the Python guide's Chat Tool UI section).

```js
import { getBaselodeToolDefinitions } from 'baselode/tool-ui/contracts';

const definitions = getBaselodeToolDefinitions({
  toolNames: { 'scatter-plot': 'plot_assays' }, // same option as the toolkit
  kinds: ['strip-log', 'scatter-plot'],         // optional subset, in this order
  descriptions: { 'strip-log': 'Show a strip log for one of our holes.' },
});
```

The schema describes the payload itself, so how you use it depends on who
writes the payload:

- **The model writes the payload.** Use `inputSchema` as the tool's
  parameters, and set `payloadSource: 'args'` on the assistant-ui toolkit.
  - Claude Messages API: `{ name, description, input_schema: inputSchema }`.
  - OpenAI Responses API: `{ type: 'function', name, description, parameters: inputSchema, strict: false }`.
    Set `strict: false` explicitly: strict mode needs every field required
    and closed objects, and the Responses API may otherwise apply it.
  - MCP: `{ name, description, inputSchema }`.
- **Your backend builds the payload.** Your tool keeps its own parameters,
  such as a hole id. The payload schema is then the tool's result: use it as
  MCP `outputSchema`, or to check results before returning them.

`getBaselodeToolUiJsonSchema(kind)` returns one schema on its own.
`getBaselodeToolDefinitions()` and `getBaselodeToolUiJsonSchema()` return fresh
objects on each call, so they are safe to change. `BASELODE_TOOL_UI_DESCRIPTIONS`
holds the default descriptions and is frozen: use the `descriptions` option to
replace one. The JSON Schema leaves out rules it
cannot express, such as equal raster band shapes, or a 3D scene strip log
having one value per depth; `parseBaselodeToolUiResult` still checks those.

Each 3D scene layer is typed to what the scene draws: hole traces need
numeric `x`, `y` and `z`, structural discs a `hole_id`, blocks a centre, and
a saved camera view both `camera` and `target`. A malformed layer is
reported with the field that is wrong, such as
`drillholes.holes.0.points.3.z`, instead of drawing an empty or broken scene.
Rows keep their other keys, which the scene shows when an object is clicked.
Measured values may be `null` (a structure without a dip, a block without a
grade); the scene skips or greys them.

#### Payload sizes

A Tool UI result goes into the chat transcript and usually back into the
model's context, so keep it small. `BASELODE_TOOL_UI_SIZE_LIMITS` gives the
recommended largest size of each widget's data, and the field descriptions
in the tool definitions tell the model the same numbers:

| Widget | Recommended largest size |
|---|---|
| Strip log | 1,000 rows in `hole.points` |
| Multi-hole strip log | 10 holes, 3,000 rows across all of them |
| 3D scene | 200 holes, 20,000 trace points in all, 50 strip logs, 2,000 structural discs, 20,000 blocks |
| Geophysics raster | 40,000 cells per band (about 200 by 200) |
| Scatter, histogram, box, violin and ternary plots | 2,000 rows |
| Map | 5,000 features, 50,000 positions in all |

These are guidance, not checks: larger results still validate and draw.
Two helpers, also in `baselode/tool-ui/contracts`, thin data to fit:

```js
import {
  BASELODE_TOOL_UI_SIZE_LIMITS,
  mergeBaselodeStripLogPoints,
  sampleBaselodeToolUiRows,
} from 'baselode/tool-ui/contracts';

// A seeded random sample, kept in order: the same rows and seed give the same sample.
const rows = sampleBaselodeToolUiRows(assays, BASELODE_TOOL_UI_SIZE_LIMITS['scatter-plot'].rows, { seed: 0 });

// Merge neighbouring intervals, never across an unsampled gap: numbers become
// the length-weighted mean, categories take the value covering the most depth.
const points = mergeBaselodeStripLogPoints(holeRows, BASELODE_TOOL_UI_SIZE_LIMITS['strip-log'].points);
```

Python's `baselode.tool_ui.limits` picks exactly the same rows.

#### Payload versions

Tool results are saved in chat transcripts, so a result written for an older
payload format must still draw after Baselode changes the format. Every
result may carry `version`, and a result without one is version 1.
`BASELODE_TOOL_UI_RESULT_VERSION` is the current version, also 1.

`parseBaselodeToolUiResult`, the `safeParseSerializable*` helpers and the
assistant-ui toolkit upgrade an older result to the current format before
checking it, so old transcripts keep drawing. A result from a newer format
than the installed Baselode is rejected with a message on `version` saying
to update. `upgradeBaselodeToolUiResult(kind, result)` does the upgrade on
its own, for code that reads an old result's fields directly.

How Baselode changes the format:

- **Additive changes** (a new optional field, a new chart type, a looser
  limit) keep the version. Older results are still valid.
- **Breaking changes** (a renamed, removed or reinterpreted field, or a newly
  required one) raise the version by one, for every widget kind at once,
  and add an upgrade step for the changed kind from the previous version,
  in both JavaScript and Python. Kinds that did not change pass through.
- From the first breaking change on, the tool definitions require `version`
  with the new number, so model-written results say which format they use.
  A result without a version is always read as version 1.
- Each breaking change is listed in the release notes with the version it
  introduced.

#### Multi-hole strip log

`baselode_strip_log_grid` (kind `strip-log-grid`, component
`BaselodeStripLogGridToolUI`) draws several holes side by side, each with the
same tracks against one depth axis, for comparing or correlating holes. Its
result is a strip log's with `holes` in place of `hole`:

```js
{
  id: 'section-A-logs',
  holes: [
    { id: 'DH1', points: [{ from: 0, to: 12, au_ppm: 0.11, lithology: 'SAP' }] },
    { id: 'DH2', label: 'DH2 (east)', points: [{ from: 0, to: 8, au_ppm: 0.4, lithology: 'BAS' }] },
  ],
  tracks: [{ property: 'au_ppm', chartType: 'bar' }, { property: 'lithology' }],
}
```

- **Tracks are shared:** a change the user makes to a track, such as its property or chart type, applies to every hole.
- **One depth window:** without `depthRange` or `defaultDepthRange`, every hole starts on the depths of all the holes, from the collar. Zooming or autoscaling one hole does the same to them all.
- **The same assays:** a multi-assay track draws the same assays in every hole. A hole draws what it has: one of a two-curve track's assays as a single curve, and categories recorded only at single depths as a point log.
- **One colour per category:** a category has the same colour in every hole. Each plot has its own legend under it, as in the single-hole strip log.
- **Events:** the same as the single-hole strip log. Interval clicks and depth changes also carry the `holeId` they came from.
- **Layout:** each hole takes at least 160 px per track, and the holes scroll sideways when they don't fit.

Hole ids must be unique within a result.

#### Map

`baselode_map` (kind `map`, component `BaselodeMapToolUI`) draws GeoJSON
points, lines and polygons on a map, such as drillhole collars, hole traces,
samples and tenements, with [MapLibre](https://maplibre.org). Baselode never
imports `maplibre-gl`, so apps without maps build without it. An app that
shows maps installs `maplibre-gl` (5 or later) and passes it in once, before
the first map:

```js
import * as maplibregl from 'maplibre-gl';
import { setBaselodeMapLibre } from 'baselode/tool-ui';

setBaselodeMapLibre(maplibregl);
```

`setBaselodeMapLibre` is also exported by `baselode/tool-ui/registry`,
`baselode/tool-ui/mount` and `baselode/assistant-ui`. Until it is called,
a map says it needs MapLibre.

```js
{
  id: 'prospect',
  crs: 'EPSG:28351',
  data: {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', id: 'DH1', geometry: { type: 'Point', coordinates: [384200, 6612400] }, properties: { depth: 120, max_au_ppm: 2.1 } },
      { type: 'Feature', id: 'DH2', geometry: { type: 'Point', coordinates: [384300, 6612480] }, properties: { depth: 80, max_au_ppm: 0.3 } },
      { type: 'Feature', id: 'DH1', geometry: { type: 'LineString', coordinates: [[384200, 6612400], [384242, 6612442]] } },
      { type: 'Feature', id: 'E 51/1234', geometry: { type: 'Polygon', coordinates: [[[384080, 6612280], [384720, 6612240], [384760, 6612780], [384080, 6612280]]] } },
    ],
  },
  colorBy: 'max_au_ppm',
}
```

- **Features:** `data` is a GeoJSON FeatureCollection of Point, MultiPoint, LineString, MultiLineString, Polygon and MultiPolygon features. Polygon rings must close: the last position repeats the first. A feature's `id` names it; its `properties` are the values to show, colour or size by. The component also takes an array of features. Polygons draw under lines, and lines under points.
- **Coordinates:** positions are longitude and latitude, or eastings and northings with their `crs`: an EPSG code or a proj4 definition. MGA and AMG zones (GDA2020, GDA94, AGD84, AGD66) and the WGS84 UTM zones work by code; register others with `proj4.defs`. A proj4 definition may leave out a datum shift that moves features by tens of metres, so the Python builder converts other systems to longitude and latitude with pyproj. A local mine grid can't be placed on a map; convert it first. Lines and polygons across the 180° meridian take the short way, and an area across it opens at its own scale. A feature with a position that can't be placed is left out, and the map says how many.
- **Colour and size:** `colorBy` colours every kind of feature by a number on Baselode's assay ramp, or by text with one colour per value (`colourMap` names the colours); `color` colours features without a `colorBy` value (default: gold without `colorBy`, grey for missing values). `sizeBy` sizes points by a number. The legend under the map hides and shows its entries on points, lines and polygons alike.
- **Labels:** points are named beside them by `labelBy`, or by their id when that is missing, when there are 30 or fewer and none share a position, or as `labels` says.
- **Interaction:** pointing at a feature shows its values, with the coordinates of a point. Clicking it calls `onFeatureClick({ id, label, properties, geometryType, longitude, latitude })`, with the longitude within ±180°, which the toolkit reports as `feature-click` ("The user clicked DH1 on the map."); a point is picked before a line, and a line before a polygon. The mouse wheel zooms the map while the pointer is over it; the button in the corner shows everything again.
- **Graphics memory:** each map holds a WebGL context, and browsers allow only a few, so a map is created only when the user scrolls near it. A map that loses its context, or whose basemap style fails to load, says so and offers **Try again**.
- **Theme:** a theme change repaints the map's background in place, keeping the user's view.

**Basemap.** A result may ask for `basemap: 'satellite'` (Esri World
Imagery, the default) or `'none'`. The app showing the widget chooses for
every map through the `widgetProps` option of the assistant-ui toolkit
or `mountBaselodeToolUi`, which is drawn over the result's own props:

```js
createBaselodeAssistantUiToolkit({
  widgetProps: { map: { basemap: 'https://tiles.example.com/styles/outdoor/style.json' } },
});
```

`basemap` is then `'satellite'`, `'none'`, a MapLibre style URL or a style
object. Tile services ask to be credited; the map shows the credits of its
sources, including those a source reads from its TileJSON, behind a small **i** button in a corner: they are folded
until the user opens them, and fold again once the user moves the map. A page whose content security policy limits images or
connections must allow the tile servers, such as `server.arcgisonline.com`
for satellite imagery, or use `'none'`.

**MapLibre 6.** maplibre-gl 6 loads its worker from a file beside its own
module, which bundlers move. Tell it where the worker is once, as for any
MapLibre map in the app; with Vite:

```js
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

setWorkerUrl(workerUrl);
```

maplibre-gl 5 needs no setup. The widget brings the few MapLibre styles it
uses, so the app need not import `maplibre-gl/dist/maplibre-gl.css`.

#### Per-property unit metadata

`BaselodeStripLogToolUI` accepts an optional `propertyMeta` map that attaches a value unit and raw source attribute to each property. The formatted label (`Au (ppm)`, or `Au (ppm, source: Au_ppb)` when the source attribute differs from the display label — i.e. `meta.label` if provided, otherwise the bare property key) names the track once, in its property dropdown or, when the property is fixed, its title, and labels the hover tooltip; selection identity and `track.property` still use the bare property key. A single-property track leaves its value axis untitled, since the label above already names it.

```jsx
<BaselodeStripLogToolUI
  // ...
  propertyOptions={['Au', 'Cu', 'Ni']}
  propertyMeta={{
    Au: { unit: 'ppm', sourceAttribute: 'Au_ppb' },
    Cu: { unit: 'ppm', sourceAttribute: 'Cu_ppm' },
    Ni: { unit: '%' },
  }}
/>
```

Each entry is `{ label?, unit?, sourceAttribute? }`. The source attribute is
omitted from the display when it matches the label. `propertyMeta` is optional
and may be partial — missing keys fall back to the bare property name.

Pass `deriveMetaFromRows` to back-fill metadata for keys absent from
`propertyMeta` directly from the rows' `analysis_uom` / `analyte_attribute`
columns (a unanimous value across a property's rows is adopted; a mixed set is
ignored). With neither prop supplied, output is identical to the
pre-metadata behaviour.

#### Track settings

Each track has the same settings gear as the standard `TracePlot` strip log: chart type, colour (by a categorical column, or graded by value for markers), stepped and filled lines, log scale, hatch patterns for categorical bands, and start at 0. For multi-property charts (multi-line, multi-stacked, two-curve, composition) the track is titled with the assays it draws, and with `allowPropertySelection` the gear lists the track's numeric columns to tick; two-curve keeps exactly two. Every track header stays one row tall, so the depth axes of side-by-side tracks line up. Changes come back through `onTrackChange` as the updated track (`chartType`, `colorBy`, `stepped`, `fillArea`, `logScale`, `usePatterns`, `startFromZero`, `multiProps`). Graded colour is `colorBy: '__graded__'` (`GRADED_COLOR_BY`). The gear is on by default; `allowChartTypeSelection: false` on the strip log or on one track turns it off.

The `baselode/tool-ui` entry exports:

```js
import {
  BaselodeStripLogToolUI,
  Baselode3DSceneToolUI,
  SerializableBaselodeStripLogSchema,
  SerializableBaselode3DSceneSchema,
  safeParseSerializableBaselodeStripLog,
  safeParseSerializableBaselode3DScene,
  BASELODE_TOOL_UI_CONTRACTS,
  BASELODE_TOOL_UI_TOOL_NAMES,
  parseBaselodeToolUiResult,
} from 'baselode/tool-ui';
```

#### Theming Tool UI chrome

Every Tool UI renders as a `.baselode-tool` card: a header with the title, then the chart, scene or raster. On screen the charts' paper is transparent, so the card's background shows through; images downloaded from the Plotly mode bar keep the template's background.

Without an explicit theme, a Tool UI follows the app showing it: a `dark` or `light` class on an ancestor (the convention of `baselode-style`, Tailwind and shadcn), else a `dark` or `light` class on `<body>` or `<html>`, else the page's `color-scheme`, else light. It follows class changes on its ancestors, `<html>` and `<body>`, and the operating-system scheme, live. `template` on the strip-log and analytics Tool UIs (`baselode`, `baselode-dark`, `plotly-default`) and `background` on `Baselode3DSceneToolUI` (`white`, `black`) override it.

If your app's theme isn't visible in the page (it lives in a JavaScript theme object, or the widgets render inside a shadow root or an iframe), set it yourself. `BaselodeToolUiThemeProvider` from `baselode/tool-ui` (also exported by `baselode/assistant-ui` and `baselode/tool-ui/registry`) sets `light` or `dark` for every Tool UI and assistant state card below it; `auto`, the default, goes back to following the page, and the nearest provider wins. For assistant-ui, `createBaselodeAssistantUiToolkit({ theme: 'dark' })` does the same for every widget the toolkit draws; use the provider instead when the theme changes while the app runs. Either way, a `template` or `background` in the tool result still wins:

```jsx
import { BaselodeToolUiThemeProvider } from 'baselode/tool-ui';

<BaselodeToolUiThemeProvider theme={appTheme === 'dark' ? 'dark' : 'light'}>
  <Thread />
</BaselodeToolUiThemeProvider>
```

#### Styling Tool UI in your app

The widgets take your app's styling. Set any of these CSS variables on the widgets or on any ancestor (`html`, `body`, a chat column), and every card, chart, map and raster uses them: the Plotly charts' paper, text, grid and hover labels, and the map's background, labels and point colours. Those you leave unset keep Baselode's light or dark value, chosen by the card's theme:

```css
.chat {
  --baselode-tool-panel: #2e2927;  /* card background */
  --baselode-tool-bg: #3e3836;     /* chart paper, menus, inputs */
  --baselode-tool-ink: #ede6da;    /* text */
  --baselode-tool-ink-soft: #c9bfb0;
  --baselode-tool-muted-1: #978d7f;
  --baselode-tool-grid: rgba(237, 230, 218, 0.12);
  --baselode-tool-line: rgba(237, 230, 218, 0.12);
}
```

| Variable | Controls |
|---|---|
| `--baselode-tool-bg`, `-panel` | Chart, menu and input background; card background |
| `--baselode-tool-ink`, `-ink-soft` | Text; quieter text (titles, ticks, captions) |
| `--baselode-tool-grid`, `-line` | Chart grid; axis lines and control edges |
| `--baselode-tool-accent`, `-primary` | Focus rings and highlights |
| `--baselode-tool-muted-1`, `-muted-2`, `-muted-3` | Dividers, borders and quiet fills |
| `--baselode-tool-map-point` | Map features without a colour (`#b4c49c`) |
| `--baselode-tool-map-edge` | Map point edges (`#1a1714`) |
| `--baselode-tool-map-no-value` | Map features without a value to colour by (`#94a3b8`) |
| `--baselode-tool-font`, `--baselode-tool-title-font` | Body and title font; by default the app's font |
| `--baselode-tool-radius`, `--baselode-tool-control-radius` | Card and select corner radius |
| `--baselode-tool-surface` | Card background (any `background` value, gradients included) |
| `--baselode-tool-header-bg` | Header background |
| `--baselode-tool-control-bg` | Select background |
| `--baselode-tool-border-color` | Card border and dividers |
| `--baselode-tool-divider` | Header and legend rules |
| `--baselode-tool-shadow` | Card shadow |
| `--baselode-tool-backdrop` | A `backdrop-filter` for the card |

The text uses your app's font unless `--baselode-tool-font` is set. Charts and maps read the values when they draw and again when the page switches between light and dark, so set different values per scheme (for example under `.dark`) to restyle both. A `template` of `plotly-default` keeps Plotly's own look.

The `baselode-style` package sets the frame variables for the Baselode look, and its opt-in liquid glass scheme (`class="glass"`) turns the cards into frosted glass.

### Plotly templates

Baselode ships two built-in Plotly templates that can be applied to any strip log.

| Export | Appearance |
|---|---|
| `BASELODE_TEMPLATE` / `BASELODE_LIGHT_TEMPLATE` | White background, Inter font, neutral grey grid |
| `BASELODE_DARK_TEMPLATE` | Dark background (`#1b1b1f`), Inter font, subtle warm grid |

Pass a template to the low-level builder or to `TracePlot`:

```js
import { buildPlotConfig, BASELODE_DARK_TEMPLATE } from 'baselode';

const config = buildPlotConfig({
  points,
  isCategorical: false,
  property: 'au_ppm',
  chartType: 'markers+line',
  template: BASELODE_DARK_TEMPLATE,   // omit to use the default light template
});

Plotly.newPlot('container', config.data, config.layout);
```

With `TracePlot`:

```jsx
import { TracePlot, BASELODE_DARK_TEMPLATE } from 'baselode';

<TracePlot
  config={config}
  graph={graph}
  holeOptions={holeOptions}
  propertyOptions={propertyOptions}
  onConfigChange={handleChange}
  template={BASELODE_DARK_TEMPLATE}
/>
```

#### Building a custom template

A Baselode template is a plain object with a `layout` key (and optionally a `data` key for trace defaults) — the same shape as a [Plotly template object](https://plotly.com/javascript/layout-template/).  You do not need to register it anywhere; just pass it directly.

```js
const MY_TEMPLATE = {
  layout: {
    paper_bgcolor: '#0f1117',
    plot_bgcolor:  '#0f1117',
    font: { family: 'JetBrains Mono, monospace', color: '#e2e8f0', size: 13 },
    colorway: ['#38bdf8', '#34d399', '#fb923c', '#f472b6', '#a78bfa'],
    xaxis: {
      showline: false,
      showgrid: true,
      gridcolor: '#1e293b',
      tickfont: { color: '#94a3b8' },
    },
    yaxis: {
      showline: false,
      showgrid: true,
      gridcolor: '#1e293b',
      tickfont: { color: '#94a3b8' },
    },
    hoverlabel: {
      bgcolor: '#1e293b',
      bordercolor: '#38bdf8',
      font: { color: '#e2e8f0', size: 12 },
    },
  },
};

const config = buildPlotConfig({ points, property, chartType, template: MY_TEMPLATE });
```

### Colour mapping

#### Automatic commodity colours

Baselode automatically detects commodity elements in column names and applies a matching colour.  A column called `Au_ppm`, `au_ppb`, or `AU` will all render in gold; `Cu_pct` will render in copper-brown.

No configuration is required — pass the column name to `buildPlotConfig` and detection is automatic.

#### Built-in semantic colour maps

For categorical strip logs (geology codes, lithology, alteration) two built-in maps are available:

| Name | Contents |
|---|---|
| `'commodity'` | 18 commodity elements (Au, Ag, Cu, Fe, Ni, …) |
| `'lithology'` | ~30 common rock types (granite, basalt, shale, …) |

```js
import { buildCategoricalStripLogConfig } from 'baselode';

const config = buildCategoricalStripLogConfig(rows, {
  fromCol: 'from',
  toCol:   'to',
  categoryCol: 'geology_code',
  colourMap: 'lithology',          // use the built-in lithology map
});
```

You can also look up individual values:

```js
import { getColour, LITHOLOGY_COLOURS } from 'baselode';

const colour = getColour('granite', LITHOLOGY_COLOURS);  // '#EF9A9A'
```

#### Custom colour maps

Supply any plain object mapping category strings to CSS colour values:

```js
const ALTERATION_COLOURS = {
  'potassic':     '#e53e3e',
  'phyllic':      '#d69e2e',
  'propylitic':   '#38a169',
  'argillic':     '#3182ce',
  'silicification': '#805ad5',
};

const config = buildCategoricalStripLogConfig(rows, {
  fromCol:     'from',
  toCol:       'to',
  categoryCol: 'alteration_type',
  colourMap:   ALTERATION_COLOURS,
});
```

Lookup is case-insensitive, so `"Potassic"` and `"potassic"` both match.  Categories absent from the map fall back to a built-in rotation palette.

#### Lithology hatch patterns

Categorical bands can additionally carry a Plotly-native hatch fill via a
pattern map (category → pattern shape: `"/"`, `"\\"`, `"x"`, `"-"`, `"|"`,
`"+"`, `"."`, or `""` for solid). The built-in `'lithology'` map follows common
geologic conventions (sandstone dotted, shale/mudstone dashed, limestone
crossed, …) and its keys are a subset of `LITHOLOGY_COLOURS`:

```js
import { buildPlotConfig, LITHOLOGY_PATTERNS, resolvePatternMap } from 'baselode';

const config = buildPlotConfig({
  points,
  isCategorical: true,
  property: 'lithology',
  chartType: 'categorical',
  colourMap: 'lithology',
  patternMap: 'lithology',   // or a custom { category: shape } object
});
```

The hatch renders as a light white overlay on the existing band colour;
categories without a mapped shape stay solid. Lookup is case-insensitive, like
the colour maps. In the strip-log Tool UI, set `usePatterns: true` on a
categorical track to resolve the built-in lithology patterns.

### Color scale

Continuous numeric color scales for 3D viewers and maps:

```js
import { buildEqualRangeColorScale, getEqualRangeColor, ASSAY_COLOR_PALETTE_10 } from 'baselode';

const scale  = buildEqualRangeColorScale(values, ASSAY_COLOR_PALETTE_10);
const colour = getEqualRangeColor(scale, 2.5);  // '#...'
```

---

## 3D Scene

### Baselode3DScene

<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:1rem">
  <img src="/screenshots/v0.1.68-3d-drillholes.png" alt="3D drillhole viewer" style="border-radius:8px;border:1px solid #e2e8f0;width:100%" />
  <img src="/screenshots/v0.1.68-3d-blockmodel.png" alt="3D block model viewer" style="border-radius:8px;border:1px solid #e2e8f0;width:100%" />
</div>

`Baselode3DScene` is a thin orchestrator that owns the WebGL context and delegates rendering to domain-specific modules (`drillholeScene`, `blockModelScene`, `structuralScene`).  Use it directly or through the pre-built React wrapper.

```js
import { Baselode3DScene } from 'baselode';

const scene = new Baselode3DScene();
scene.init(containerElement);   // attach to a DOM container

// Drillholes (desurveyed trace objects)
scene.setDrillholes(holes, { selectedAssayVariable: 'au_ppm', assayIntervalsByHole });

// Block model
scene.setBlocks(blockRows, 'au_ppm', stats);

// Structural discs
scene.setStructuralDiscs(structuralRows, holes, { radius: 5, opacity: 0.75 });

// Click handlers
scene.setDrillholeClickHandler(({ holeId }) => console.log(holeId));
scene.setBlockClickHandler((blockRow) => console.log(blockRow));

// Cleanup
scene.dispose();
```

#### Rendering on demand

The scene draws a frame only when something visible may have changed: the camera moves, an animation runs (camera tween, colour cross-fade, pivot marker fade, gizmo turn), the viewport is resized, or a `Baselode3DScene` method or exported scene-module function such as `setDrillholeFilter(scene, ...)` is called. An untouched scene draws nothing. Orbit controls have no damping: the camera stops when you let go, and so does drawing. OrbitControls is updated only after the camera or orbit target changes, on a requested frame (call `scene.requestRender()` after changing limits such as `controls.maxDistance`), in continuous mode, or while `controls.autoRotate` is on; setting `controls.enableDamping = true` brings the glide back but makes the scene redraw continuously.

Changes made to three.js objects directly, through `scene.scene`, need `scene.requestRender()` to appear. If you cannot call it, set `idleRenderIntervalMs` to redraw periodically.

```js
const scene = new Baselode3DScene({
  idleRenderIntervalMs: 0,     // > 0 redraws periodically (default 0: never)
  renderMode: 'on-demand',     // 'continuous' draws every frame
});

scene.init(containerElement);
scene.scene.add(myMesh);
scene.requestRender();
```

#### Drillholes: one mesh, colour by anything

All drillholes are drawn as **one merged tube mesh**.  Colour is resolved in
the shader from a per-hole *interval texture* indexed by measured depth, so a
1 m interval is painted exactly no matter how sparse the survey stations are,
and changing the attribute, palette, binning or scale never rebuilds geometry.

```js
scene.setDrillholes(holes, {
  selectedAssayVariable: 'au_ppm',
  assayIntervalsByHole,          // { holeId: [{ from, to, value }] }
  scaleMode: 'quantile',         // 'quantile' | 'linear' | 'log'
  continuous: false,             // smooth ramp for linear / log
  radius: 2.5,                   // scene units; omit for an extent-based default
  labels: true,                  // hole-id labels above collars
  collars: true,                 // collar markers
  lod: { enabled: true, distanceFactor: 5 },   // screen-width lines when far away
});

// Recolour instantly (cross-fades on the GPU); returns legend entries
const legend = scene.setDrillholeColorBy({ selectedAssayVariable: 'lithology', isCategoricalVariable: true, assayIntervalsByHole: geologyIntervals });
legend.entries.forEach(({ color, label }) => { /* draw your legend */ });

scene.setDrillholeRadius(4);                          // world units
scene.setDrillholeRadius({ screenPixels: 5 });        // constant width on screen
scene.setDrillholeFilter(['DDH001', 'DDH007']);       // ghost every other hole (null shows all)
scene.setSelectedDrillhole('DDH001');                 // highlight one hole; others desaturate
scene.setDrillholeAnnotations({ labels: false });
```

Clicks report `{ holeId, project, md, point }`; register `setHoverHandler`
for a live readout and `setEmptyClickHandler` to react to clicks on empty space.

#### Navigation

Orbit controls use the Blender conventions: right-drag orbits **around the
point you grab** (the pivot slides to the depth under the cursor), the wheel
zooms toward the cursor, and double-clicking focuses on a point (double-click
empty space frames everything).  Every programmatic move is animated.

```js
scene.fitAll();                        // frame everything (Home)
scene.viewFrom('north');               // 'north' | 'south' | 'east' | 'west' | 'top' | 'bottom'
scene.setProjection('orthographic');   // or 'perspective' (key 5)
scene.focusOnPoint({ x, y, z });
scene.setControlMode('walk');          // Z-up first-person: W A S D, Q E, Shift, wheel = speed
scene.setGroundGridVisible(true);      // fading grid at collar datum (G)
scene.setExtentBoxVisible(true);       // hairline extent box with dimensions
scene.setFogEnabled(true);             // depth-cue fog
scene.getHudState();                   // heading, scale, pivot, footprint — for overlays
```

Keyboard: `1 / 3 / 7` look north / east / down (Ctrl inverts), `5` projection,
`F` frame selection, `Home` frame all, `.` pivot on selection, `[ ]` step a
section, `G` grid, `L` labels, `Esc` clear.  The viewport gizmo is a cube
labelled E / W / N / S / UP / DOWN.

`Baselode3DHud` renders a north arrow, scale bar, plan-view mini-map (click
to move the pivot), cursor coordinates and a keyboard cheat-sheet:

```jsx
<Baselode3DHud scene={scene} dark={darkBackground} paths={planViewTraces} />
```

### React component — Baselode3DControls

Drop-in React component with orbit controls, a camera gizmo, and a controls panel:

```jsx
import { Baselode3DControls } from 'baselode';
import 'baselode/style.css';

<Baselode3DControls
  traces={traces}
  structuralDiscs={discs}
  colorBy="au_ppm"
/>
```

### React component — BlockModelWidget

Interactive 3D block model viewer:

```jsx
import { BlockModelWidget } from 'baselode';
import 'baselode/style.css';

<BlockModelWidget
  blocks={blocks}
  colorProperty="grade"
/>
```

### 3D payload builders

```js
import { tracesAsSegments, intervalsAsTubes, annotationsFromIntervals } from 'baselode';

const segments    = tracesAsSegments(traces);
const tubes       = intervalsAsTubes(assays, { colorBy: 'au_ppm', radius: 2 });
const annotations = annotationsFromIntervals(assays);
```

### Structural disc builder

```js
import { buildStructuralDiscs, sortStructuralDiscs } from 'baselode';

// Rows with 3D positions and dip/azimuth (see computeStructuralPositions)
const discs = buildStructuralDiscs(positionedStructures, { radius: 5, opacity: 0.75 });
scene.add(discs); // a THREE.Group holding one InstancedMesh

// Before each render of your own scene: keep the transparent discs back to front
sortStructuralDiscs(discs.children[0], camera);
```

`Baselode3DScene.setStructuralDiscs(structures, holes, opts)` does all of this for you: it positions the measurements along the hole traces, builds the discs and sorts them each frame.

### Polygonal grade blocks — 3D rendering

`addGradeBlocksToScene` renders each block as a `THREE.Mesh` with flat-shaded `MeshStandardMaterial` and an edge-highlight `LineSegments` child (hidden by default, shown on selection).

```js
import { Baselode3DScene, loadGradeBlocksFromJson, addGradeBlocksToScene } from 'baselode';

const scene = new Baselode3DScene();
scene.init(containerElement);

const blockSet = loadGradeBlocksFromJson(json);
const group    = addGradeBlocksToScene(scene.scene, blockSet, { defaultOpacity: 0.85 });

// Register meshes so the built-in selection glow fires on click
scene.selectables = Array.from(group.children);
```

**Click selection and edge highlight**

When a mesh is clicked the scene's built-in raycast handler applies a glow outline (`OutlinePass`) around the outer silhouette.  Each mesh also carries a hidden `LineSegments` child built from `EdgesGeometry` — showing it on selection highlights every polyhedral edge explicitly:

```js
// Show/hide the edge overlay when selection changes
group.children.forEach((mesh) => {
  const edgeLines = mesh.children[0];
  if (edgeLines) edgeLines.visible = mesh.userData.id === selectedId;
});
```

`mesh.userData` contains `{ id, attributes }` from the source JSON, available in the click callback.

---

## Geophysics raster viewer

For numeric grids such as magnetics, radiometrics, gravity, and conductivity,
use `GeophysicsRasterViewer`. It renders a portable bands-first payload to a
Canvas with a colour bar, raster summary and cursor read-out, plus controls
for colour scale, stretch and illuminated relief. Pass `value` and
`onViewChange` to own the display state from your application, or omit them
for the built-in state; `showControls={false}` gives a static view.

```jsx
import { GeophysicsRasterViewer } from 'baselode';

function Magnetics({ raster }) {
  const [view, setView] = useState({
    palette: 'turbo',
    stretch: { mode: 'equalize' },
    hillshade: { enabled: true, azimuth: 315, altitude: 45, strength: 0.65, zFactor: 'auto' },
  });
  return <GeophysicsRasterViewer raster={raster} units="nT" value={view} onViewChange={setView} />;
}
```

| View field | Values |
|---|---|
| `palette` | `viridis`, `magma`, `inferno`, `plasma`, `cividis`, `turbo`, `diverging`, `rainbow`, `magnetic`, `terrain`, `grayscale` |
| `reversePalette` | `true` runs the scale from high to low |
| `stretch` | `{ mode: 'relative', low: 2, high: 98 }` (percentiles, default), `{ mode: 'absolute', min, max }` (data units), `{ mode: 'equalize' }` |
| `hillshade` | `enabled`, `azimuth` (° from north), `altitude` (°), `strength` (0–1), `zFactor` (number or `'auto'`) |

The older `clipRange: [low, high]` is still accepted as an absolute stretch.
`renderGeophysicsRaster`, `geophysicsHillshade` and `createGeophysicsStretch`
expose the same rendering without React; they match Python's
`baselode.geophysics.colourize` and `hillshade` cell for cell.

The payload is compatible with Python's `GeophysicsRaster.to_payload()`:

```js
const raster = {
  data: [[[12.4, 11.8], [13.1, null]]], // [band][row][column]
  transform: [50, 0, 500000, 0, -50, 7000000],
  crs: 'EPSG:28351',
  nodata: -9999,
  bandNames: ['tmi'],
};
```

For files selected in a browser, `loadGeoTiff()` reads GeoTIFF and COG data
directly (including its georeferencing) using the bundled `geotiff` runtime,
and `loadErs()` reads ER Mapper grids from the `.ers` header and its data file
(the same name without `.ers`). Both take `maxCells` to block-average large
grids while reading, so a regional survey never becomes a full-size array in
the browser:

```js
import { loadErs, loadGeoTiff } from 'baselode';

const tmi = await loadGeoTiff('/data/regional_tmi.tif', { maxCells: 2_000_000 });
// From an <input type="file" multiple> selection:
const gravity = await loadErs(headerFile, dataFile, { maxCells: 2_000_000 });
```

`loadErs` matches Python's `read_ers`: band names and units come from
`BandId`, `NullCellValue` cells are missing, and GDA94/GDA2020/AGD/WGS84
datums map to `EPSG:` codes. `decimateGeophysicsRaster(raster, maxCells)`
gives the same area-weighted mean as Python's `GeophysicsRaster.decimate`.

The same filters and enhancements as Python run in the browser and match it
cell for cell. Each returns a new raster with the step appended to
`metadata.processing`:

```js
import { geophysicsReduceToPole, geophysicsTiltDerivative, processGeophysicsRaster } from 'baselode';

const rtp = geophysicsReduceToPole(raster, { inclination: -55.2, declination: 1.4 });
const tilt = geophysicsTiltDerivative(rtp);
const regional = processGeophysicsRaster(raster, 'upward_continuation', { height: 500 });
```

| Function | Options |
| --- | --- |
| `geophysicsLowPass`, `geophysicsHighPass` | `wavelength`, `method` (`'gaussian'`/`'butterworth'`), `order`, `detrend` |
| `geophysicsBandPass` | `longWavelength`, `shortWavelength`, `method`, `order`, `detrend` |
| `geophysicsVerticalDerivative` | `order` (1 for 1VD, 2 for 2VD) |
| `geophysicsHorizontalDerivative` | `direction` (`'east'`/`'north'`) |
| `geophysicsTotalHorizontalDerivative`, `geophysicsTiltDerivative`, `geophysicsAnalyticSignal` | none |
| `geophysicsUpwardContinuation` | `height` |
| `geophysicsReduceToPole` | `inclination`, `declination` (degrees) |

`processGeophysicsRaster(raster, operation, options)` applies one by its
Python name (`GEOPHYSICS_OPERATIONS`). Distances use linear CRS units;
reproject geographic grids before processing. `readErs` and `loadGeoTiff` record those
units in `metadata.crs_units` (`'degree'`, `'metre'`, `'foot'`,
`'us_survey_foot'`, or null when a GeoTIFF does not say).

Large grids take up to a second or so to process. To keep a page responsive,
run the work in a Web Worker: `baselode/geophysics` exports the raster,
ERS/GeoTIFF and processing functions without React, Plotly or the DOM.

```js
// geophysicsWorker.js
import { createGeophysicsRaster, processGeophysicsRaster } from 'baselode/geophysics';

self.onmessage = ({ data: { raster, operation, options } }) => {
  self.postMessage(processGeophysicsRaster(createGeophysicsRaster(raster), operation, options));
};
```

Crop, clip, combine and gap-fill grids in the browser too, and save the
result as ER Mapper or GeoTIFF:

```js
import {
  combineGeophysicsRasters, cropGeophysicsRaster, encodeErs, encodeGeoTiff,
  fillGeophysicsGaps, geophysicsUpwardContinuation,
} from 'baselode';

const regional = geophysicsUpwardContinuation(tmi, { height: 1000 });
const residual = combineGeophysicsRasters(tmi, regional, 'subtract');
const area = cropGeophysicsRaster(residual, [402000, 6488000, 418000, 6502000]);
const filled = fillGeophysicsGaps(area, { maxDistance: 5 });

const tiff = new Blob([encodeGeoTiff(filled)], { type: 'image/tiff' });
const { header, data } = encodeErs(filled, { name: 'residual.ers' }); // save as residual.ers + residual
```

Apply wavelength filters on the Python side, then transfer the payload. The
Tool UI equivalent is the `geophysics-raster` primitive with canonical name
`baselode_geophysics_raster`. It defaults to a static, chat-sized view
(`showControls: false`, height 360). Python's
`GeophysicsRaster.to_tool_ui_payload()` builds a decimated result for it.

### Sampling grids at drillholes

Read grid values at collars, trace stations or along a section line. Pass `crs` when the points use a different coordinate system from the grid:

```js
import { sampleGeophysicsRows, sampleGeophysicsProfile } from 'baselode';

// Collars in MGA zone 50 against a GDA94 lat/long Bouguer grid
const withGravity = sampleGeophysicsRows(raster, collars, { field: 'bouguer', crs: 'EPSG:28350' });

const profile = sampleGeophysicsProfile(raster, [[452000, 7150000], [461500, 7153200]], {
  spacing: 50,
  crs: 'EPSG:28350',
});
// [{ distance: 0, x: 452000, y: 7150000, value: -612.4 }, ...]
```

Points off the grid, or next to a gap, come back as `null` instead of an invented value. See the [API reference](/api/javascript#sampling) for the options.

## Raster Overlays

A raster overlay drapes a georeferenced image (geology map, satellite photo, survey grid, etc.) as a flat plane in the 3D scene.  The image is placed at a specified elevation and bounded to real-world coordinates so it aligns with drillhole traces.

### Image format

`Baselode3DScene` uses Three.js's built-in `TextureLoader`, which supports formats the browser can decode natively: **PNG, JPEG, WebP**.  GeoTIFF is not supported directly — convert it first:

```bash
# Using GDAL
gdal_translate -of PNG my_map_georeferenced.tif my_map.png
```

### Coordinate system

Overlay bounds are expressed in the same **local scene coordinate system** as the drillhole traces (`x` = Easting offset, `y` = Northing offset, `z` = elevation in metres).  If your traces are offset from a survey origin, subtract the same origin from the GeoTIFF corner coordinates:

```js
// GeoTIFF corners in MGA zone 50 (metres):
//   Upper Left:  (693 545, 7 675 285)
//   Lower Right: (700 469, 7 667 027)
// Scene origin chosen as centroid of drillhole collars, e.g. (697 007, 7 671 156):

const ORIGIN_E = 697_007;
const ORIGIN_N = 7_671_156;

const bounds = {
  minX: 693_545 - ORIGIN_E,   // ≈ -3 462
  maxX: 700_469 - ORIGIN_E,   // ≈  3 462
  minY: 7_667_027 - ORIGIN_N, // ≈ -4 129
  maxY: 7_675_285 - ORIGIN_N, // ≈  4 129
};
```

Bounds can also be expressed as an origin + size object:

```js
const bounds = { x: -3462, y: -4129, width: 6924, height: 8258 };
```

### Loading a raster overlay

```js
import { createRasterOverlay } from 'baselode';

const layer = await createRasterOverlay({
  id: 'geology-map',          // unique identifier (auto-generated if omitted)
  name: 'Regional geology',   // display name
  source: { type: 'url', url: '/maps/geology.png' },
  bounds,                     // placement bounds in scene coordinates
  elevation: 350,             // Z position (metres above datum); default 0
  opacity: 0.85,              // initial opacity 0–1; default 1
  visible: true,              // initial visibility; default true
});

scene.addRasterOverlay(layer);
```

#### Loading from a browser File object

When the user uploads a file via `<input type="file">`:

```js
const [file] = event.target.files;
const layer = await createRasterOverlay({
  source: { type: 'file', file },
  bounds,
  elevation: 350,
});
scene.addRasterOverlay(layer);
```

#### Supplying a pre-built Three.js texture

```js
import * as THREE from 'three';

const texture = new THREE.TextureLoader().load('/maps/geology.png');
const layer = await createRasterOverlay({
  source: { type: 'texture', texture },
  bounds,
});
scene.addRasterOverlay(layer);
```

### Runtime controls

Opacity, visibility, and elevation can be changed at any time without recreating the overlay:

```js
scene.setRasterOverlayOpacity('geology-map', 0.5);
scene.setRasterOverlayVisibility('geology-map', false);
scene.setRasterOverlayElevation('geology-map', 400);  // shift Z
```

### Listing and removing overlays

```js
// Retrieve a layer by id
const layer = scene.getRasterOverlay('geology-map');

// List all active overlays
const layers = scene.listRasterOverlays();

// Remove one overlay and free its GPU resources
scene.removeRasterOverlay('geology-map');

// Remove all overlays
scene.clearRasterOverlays();
```

### Complete example (React)

```jsx
import { useEffect, useRef } from 'react';
import { Baselode3DScene, createRasterOverlay } from 'baselode';

const BOUNDS = { minX: -3462, maxX: 3462, minY: -4129, maxY: 4129 };

export default function MapScene({ holes }) {
  const containerRef = useRef(null);
  const sceneRef = useRef(null);

  useEffect(() => {
    const scene = new Baselode3DScene();
    scene.init(containerRef.current);
    sceneRef.current = scene;

    scene.setDrillholes(holes, { preserveView: false });

    createRasterOverlay({
      id: 'geology',
      source: { type: 'url', url: '/maps/geology.png' },
      bounds: BOUNDS,
      elevation: 350,
      opacity: 0.8,
    }).then((layer) => scene.addRasterOverlay(layer));

    const onResize = () => scene.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      scene.dispose();
    };
  }, []);

  return <div ref={containerRef} style={{ width: '100%', height: '100vh' }} />;
}
```

---

## Terrain Surface

`createTerrainSurface` turns an elevation grid into a mesh under the drillholes. It is useful for showing collars against topography or a DEM window around a project. Baselode does no reprojection, so the grid and bounds must already be in the same projected or local units as the rest of the scene.

```js
import { createTerrainSurface } from 'baselode';

const terrain = createTerrainSurface({
  grid: { width: 200, height: 160, elevations, nodata: -9999 }, // row 0 = north edge
  bounds: { minX: 500000, minY: 6900000, maxX: 510000, maxY: 6908000 },
  skirt: true,      // display-only wall around the outer edge
  opacity: 0.8,
});

if (!terrain.empty) scene.setTerrain(terrain);
scene.setTerrainOpacity(0.5);
scene.setTerrainVisible(false);
scene.clearTerrain();
```

Missing data shows as holes in the mesh. Baselode never interpolates elevations across them. Vertical exaggeration is applied only when you pass `verticalExaggeration`. Large grids are decimated to `vertexBudget` vertices (300 by default) along the longest side. The full option list is in the [API reference](/api/javascript#terrain-surface).

---

## Camera Controls

Programmatic camera control helpers for the 3D scene:

```js
import {
  fitCameraToBounds,
  recenterCameraToOrigin,
  lookDown,
  pan, dolly,
  setFov
} from 'baselode';

fitCameraToBounds(scene, bounds);
lookDown(scene);
setFov(scene, 45);
```

---

## Standalone Bundle

For non-React environments (e.g. embedding in a plain HTML page or a Python Dash iframe), `baselode` ships a standalone UMD/IIFE module that registers itself as `window.baselode`:

```html
<script src="baselode-module.js"></script>
<script>
  const scene = new window.baselode.Baselode3DScene(document.getElementById('canvas'));
</script>
```

The standalone bundle is built from `vite.standalone.js` in the JS package and is copied to `demo-viewer-dash/assets/` automatically:

```bash
cd javascript/packages/baselode
npm run build:module
```

### Block-model forward preparation

`describeGeophysicsBlockForward()` and `prepareGeophysicsBlockForward(request)`
are native synchronous core APIs. Supply the Python-shape definition exported by
`blockModelDefinitionToDict(model.definition)` and `model.blocks` records;
see `test/data/block_forward_example.json` and the Python guide for explicit
properties, masks, IDs and unrotated-only limits. The returned validated batches
can be executed by Python `calculate_block_forward`. No numerical JS stub is
provided. Shared TypeScript types describe requests/preparation/numerical reports.

### Density inversion requests

`describeGeophysicsDensityInversion()` / `validateGeophysicsDensityInversion(request)`
provide native synchronous core contracts, not a numerical solver. Use the shared
`test/data/density_inversion_example.json`, inspect state, and send its replay
request to Python `invert_density`. Explicit geometry, ordered density bounds/
reference/scales, supplied-sigma observations, smoothing edges and solver controls
match the Python guide. Core validation does not establish numerical operator rank.
TypeScript defines the Python result, residual QC and sensitivity/convergence fields.

### Scalar susceptibility requests

`describeGeophysicsSusceptibilityInversion()` and
`validateGeophysicsSusceptibilityInversion(request)` are native core APIs for the
shared induced-only SI/linear-TMI contract. Replay the accepted request into Python
`invert_susceptibility`; see the shared example and Python guide for the fixed
field/reference, weak-response cap and physical-model assumptions. TypeScript
includes the numerical result, fixed-field conversion and separate linear/exact
TMI residual QC. Operator rank and fitted full-vector applicability need execution.

### Magnetic vector inversion requests

`describeGeophysicsMagneticVectorInversion()` and
`validateGeophysicsMagneticVectorInversion(request)` natively validate portable
independent Cartesian-J requests. `observed` is an array of distinct component
channels or one linear-TMI channel, with explicit independent sigma/reference/
objective policies. Replay accepted requests into Python `invert_magnetic_vector`.
The shared analytic cube example and Python guide describe ordered J bounds,
componentwise L2 edges, weak-TMI applicability and16-cell/48-parameter/128-total-data
limits. TypeScript defines amplitude/frame direction (null at zero), channel QC,
point-plus-quantity operator rows, exact-TMI diagnostics and convergence results.

### Terrain-aware matrix-free requests

`describeGeophysicsPotentialFieldOperator()` /
`validateGeophysicsPotentialFieldOperator(request)` and
`describeGeophysicsPotentialFieldGridInversion()` /
`validateGeophysicsPotentialFieldGridInversion(request)` are native portable
contracts with shared schemas and TypeScript types. They enforce explicit grid
order, conservative terrain selection, IDs, units/reference, supported physical
assumptions, supplied-sigma observations, parameter bounds and work estimates.
Validation does not establish numerical convergence or conditioning. Replay an
accepted request into Python3.12+ `baselode[scalable]` for numerical evaluation or
inversion; JavaScript does not expose a numerical solver. See the Python guide
and shared operator/grid-inversion examples for the full contract.

### Exact-TMI portable requests

`describeGeophysicsExactTmiOperator()` / `validateGeophysicsExactTmiOperator()`
and `describeGeophysicsExactTmiInversion()` / `validateGeophysicsExactTmiInversion()`
validate shared exact-magnitude contracts natively. Supply fixed B0, null weak cap,
positive total-field norm floor, and explicit inversion starts/bounds/reference/
scales/supplied sigma. Replay accepted requests into Python3.12+ `scalable` for
execution. Validation cannot establish actual total-field norms, convergence or a
minimum. Numerical reports distinguish exact/linear residuals and expose a fitted
exact-forward request; inspect residuals and alternative starts after convergence.

### Sparse/compact inversion requests

`describeGeophysicsSparsePotentialFieldInversion()` and
`validateGeophysicsSparsePotentialFieldInversion(request)` provide native contracts,
TypeScript types and copied portable requests for Python3.12+ `scalable` execution.
Declare p/epsilon stages, initial values, bounds/reference/scales, independent sigma,
inner/outer/polish/backtracking controls and total execution budgets. Numerical
reports retain actual objective history, stage model path and fitted forward replay;
validation establishes neither convergence nor unique geology. See the Python guide
for logarithmic compactness, componentwise bias and separate forward-run budgets.

## Reliability ensemble requests

Use `validateGeophysicsPotentialFieldEnsemble(request)` or
`validateGeophysicsProcessingEnsemble(request)` before handing the returned
portable request to the corresponding Python runner. Shared examples are in
`test/data/`. JavaScript validates contracts and budgets; Python returns model
statistics or raster stability maps. Inspect partial outcomes, valid-member
denominators and replay records before presenting threshold persistence.
These are empirical scenario comparisons, with no posterior or geological
classification claim. See the Python guide for noise, lineage and work policies.

## Calibrated raw radiometric counts

Load a complete supplied-calibration request matching
`test/data/raw_radiometrics_example.json`, then call:

```javascript
import {validateGeophysicsRawRadiometrics, processGeophysicsRawRadiometrics}
  from 'baselode/geophysics';

const validation = validateGeophysicsRawRadiometrics(request);
if (validation.state === 'ok') {
  const report = processGeophysicsRawRadiometrics(validation.request);
  if (report.state === 'ok') {
    console.log(report.records[0].channels);
  }
}
```

The native implementation preserves complete raw requests, signed K/eU/eTh
results, conditional per-record covariance, flags and versioned stage history.
The same request replays in core Python. The example is synthetic and cannot
replace your detector calibration. See the Python guide for complete window,
air-reference, independent-background, height-domain and uncertainty contracts.
