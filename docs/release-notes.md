# Release Notes

## Unreleased

- Tool UI map: points are drawn at one size, a 5 px radius with a 1.5 px edge, at every zoom and however many there are, as Explorer's chat maps drew them. They no longer shrink as the map zooms out or as points crowd it, and the `crowdPoints` option of `prepareFeatureMap` is removed. `sizeBy` still sizes points from 4 to 12 px.
- Tool UI widgets take the app's styling. The `--baselode-tool-*` colours now work when an app sets them on any ancestor (`html`, `body`, a chat column), not only on the cards, in light and dark alike, and the Plotly charts (strip logs, multi-hole strip logs, scatter, histogram, box, violin, ternary), the map (background, labels, point edges) and the geophysics raster card draw with them. The text uses the app's font unless `--baselode-tool-font` is set (it was Inter). New map variables: `--baselode-tool-map-point`, `--baselode-tool-map-edge` and `--baselode-tool-map-no-value`. The raster card follows light and dark instead of always being dark, a card's eyebrow uses the soft ink for contrast, and the analytics charts' default marker is the soft ink in both themes. Apps that set `--baselode-tool-*` on `.baselode-tool` keep working.
- Tool UI cards are quieter by default, to sit inside chat apps without extra styling: a flat card on the panel colour with no edge or shadow, a compact header, and the title as a small muted label in capitals. Apps can still set an edge, shadow or background with `--baselode-tool-border-color`, `--baselode-tool-shadow` and `--baselode-tool-surface`, and the header and legend rules with the new `--baselode-tool-divider`. The map's default point colour is sage (`#b4c49c`), and its buttons and tooltip are lighter.
- **Breaking:** Tool UI map: the collar map is replaced by a general map. `baselode_map` (kind `map`, component `BaselodeMapToolUI`) draws a GeoJSON FeatureCollection of points, lines and polygons, such as collars, hole traces, samples and tenements, coloured by any property (on every kind of feature, with the legend hiding them alike), with points sized and labelled (`labelBy`, `labels`), and an uncoloured `color`. Clicking a feature calls `onFeatureClick({ id, label, properties, geometryType, longitude, latitude })`, reported as `feature-click`. It looks like a chat map: no zoom buttons (the wheel zooms; one button shows everything), tile credits folded until opened, and points that shrink as the map zooms out, with a thin dark edge. `baselode_collar_map`, kind `collar-map`, `BaselodeCollarMapToolUI`, `SerializableBaselodeCollarMapSchema`, `safeParseSerializableBaselodeCollarMap`, `BASELODE_COLLAR_MAP_BASEMAPS` (now `BASELODE_MAP_BASEMAPS`), `onHoleClick` on the map and Python's `collar_map_payload` are removed: send collars as Point features and traces as LineString features. Python's `map_payload` takes a GeoDataFrame, a GeoJSON FeatureCollection or a DataFrame of points; `point_features` and `trace_lines` turn collars and traces into GeoDataFrames. Recommended size: 5,000 features and 50,000 positions: `max_features` samples the features that can be drawn, and `max_vertices` thins lines, keeping their ends (points and polygons are sent whole). The map is a plan view, so the builder sends x and y only and closes polygon rings; the schema rejects rings that don't close.
- Tool UI collar map: the new `baselode_collar_map` widget (kind `collar-map`, component `BaselodeCollarMapToolUI`) puts drillhole collars on a map, drawn with MapLibre: longitude and latitude, or eastings and northings with their `crs` (an EPSG code or proj4 definition). Collars can be coloured by a grade (Baselode's assay ramp) or a category, sized by a property, labelled, and drawn with their traces; pointing at one shows its values and clicking it reports `hole-click`. The basemap is satellite imagery by default, or none; an app can give any MapLibre style. Tile credits sit behind a small button that folds away once the user moves the map. Recommended largest size: 2,000 collars and 20,000 trace points. `maplibre-gl` (5 or later) is a new optional peer dependency that Baselode never imports: an app with collar maps passes it to the new `setBaselodeMapLibre`, and with maplibre-gl 6 also tells MapLibre where its worker is (`setWorkerUrl`). Python: `baselode.tool_ui.builders.collar_map_payload`, which converts coordinate systems the widget cannot read to longitude and latitude with pyproj; `validate_tool_ui_payload` also rejects repeated collar ids.
- Tool UI host props: the assistant-ui toolkit and `mountBaselodeToolUi` take `widgetProps`, props per widget kind drawn over each result's own, such as `{ 'collar-map': { basemap: 'none' } }`.
- Tool UI multi-hole strip log: the new `baselode_strip_log_grid` widget (kind `strip-log-grid`, component `BaselodeStripLogGridToolUI`) draws several holes side by side with the same tracks against one depth axis, for comparing or correlating holes. Track changes and zooming apply to every hole, a category has one colour in every hole, and interval clicks and depth changes name the hole. Recommended largest size: 10 holes and 3,000 rows. Without a depth window in the result, every hole starts on the depths of all the holes, from the collar. A multi-assay track draws the same assays in every hole, and a hole draws what it has (a lone assay of a two-curve track as one curve, through the new `singleCurve` option of `buildPlotConfig`; categories recorded only at single depths as a point log). Python: `baselode.tool_ui.builders.strip_log_grid_payload`; `validate_tool_ui_payload` also rejects repeated hole ids.
- Strip logs: autoscaling one Tool UI strip-log track now puts every track back on the initial depth window (before, only that track reset and fell out of line), and an updated result with a different `defaultDepthRange` moves to it.
- Tool UI without React: `mountBaselodeToolUi(element, kind, result, { onEvent, theme })` from the new `baselode/tool-ui/mount` entry draws a Tool UI result into any DOM element and returns `{ update, setOptions, unmount }`, for Vue, Svelte or plain JavaScript chat apps. Invalid or empty results show the same state card as the assistant-ui toolkit, and events have the toolkit's shape. React and react-dom run underneath: `react-dom` is now an optional peer dependency, needed only for this entry. The assistant-ui toolkit and `mount` share one result view, so they parse and report the same way.
- Strip logs: Tool UI strip-log tracks show their settings gear by default. `allowChartTypeSelection` is now on unless a payload sets it to `false`, on the strip log or on a track.
- Tool UI payload versions: every Tool UI result may carry `version` (the current format is 1; a result without one is version 1). Parsing upgrades a result saved in an older format before checking it, so chat transcripts keep drawing after a breaking format change, and a result from a newer format is rejected with a message saying to update Baselode. New: `BASELODE_TOOL_UI_RESULT_VERSION` and `upgradeBaselodeToolUiResult` (from `baselode/tool-ui`, `baselode/tool-ui/contracts` and `baselode/tool-ui/registry`), and in Python `baselode.tool_ui.versions` (`result_version`, `upgrade_tool_ui_payload`), which `validate_tool_ui_payload` applies first. The JavaScript guide describes the policy for future format changes.
- CI: pull requests finish in about 2 minutes instead of 5 to 6½. The strip-log visual coverage check is now a manual workflow ("Strip-log visual coverage" in the Actions tab). Python tests run in parallel with a pip cache, and pull requests test Python 3.12 only; release runs still test 3.10 and 3.12. Checks that files are kept in step are one test each instead of one per file (the shared JSON copies went from 42 tests to 1), and the JS parity-contract exports are checked by importing the library instead of searching its source text, and tests that pinned colours, fonts and pixel offsets were removed or relaxed to the behaviour they guard. `regen_schemas` gains `--check`.
- Strip logs: each Tool UI strip-log plot has its own legend under it, as wrapping chips, instead of Plotly's in-chart legend on some charts and a list on others. It lists the categories or assays that plot drew, and a track coloured by a category names the column above its chips. A category has one colour in every track, whether a track draws category bands, colours a numeric chart by it, or draws a point log; a `colourMap` on a track still names its colours. Clicking a chip hides or shows that category or assay in its plot, and the camera button downloads a chart with its legend drawn in. (An earlier release this cycle showed one shared key above the tracks instead; that key is gone.)
- Strip logs: the Tool UI strip log no longer has a `subtitle`. The payload field is no longer listed (a payload that still sends it is accepted, and the text is not shown), and Python's `strip_log_payload` no longer takes `subtitle`.
- Strip logs: Tool UI strip-log tracks keep their dropdown, settings gear and chart inside the track when the widget narrows (window resize, a narrowing chat panel, or a chart drawn before the layout settled). Before, a chart drawn at a wider size held the track open, so the gear and the chart spilled past the track's edge. On a track too narrow for both, the gear moves under the dropdown.
- Tool UI events: the 3D scene reports drillhole, structural disc and block clicks (`onHoleClick`, `onStructureClick`, `onBlockClick`), and the scatter, histogram, box, violin and ternary charts report clicked rows (`onPointClick`) and the scatter, histogram and ternary charts selected rows (`onSelectionChange`), with row indexes into the result's `rows`. A chart that reports clicks hovers the closest point instead of the unified hover, so a click names the point under the cursor. The assistant-ui toolkit forwards them to `onEvent` as `hole-click`, `structure-click`, `block-click`, `point-click` and `selection-change`, and each registry record lists them in `callbacks`. `describeBaselodeToolUiEvent(event)` turns any Tool UI event into a short sentence for a follow-up message to the model; `BASELODE_TOOL_UI_EVENT_TYPES` maps callbacks to event types. The JavaScript chart builders take a `rowIndex` option that puts each point's input row index in the trace's `customdata`.
- Tool UI host theme: `BaselodeToolUiThemeProvider` (from `baselode/tool-ui`, `baselode/tool-ui/registry` and `baselode/assistant-ui`) sets light or dark for every Tool UI and assistant state card below it, for apps whose theme isn't visible in the page as a `dark`/`light` class or `color-scheme`. `createBaselodeAssistantUiToolkit({ theme })` and `createBaselodeAssistantToolRenderer(kind, { theme })` take the same `'auto' | 'light' | 'dark'`; any other value throws. A `template` or `background` in the tool result still wins, and `'auto'` (the default) keeps following the page as before.
- Strip logs: the Tool UI strip log has the standard strip log's settings gear. With `allowChartTypeSelection`, each track's gear holds chart type, colour (by column or graded), stepped and filled lines, log scale, hatch patterns and start at 0, and multi-property charts tick their assays there too (two-curve keeps exactly two), so every track header stays one row and depths line up across tracks. Each Tool UI track names its property once: the Property and Chart labels and the value-axis title are gone, and the title shows only when there is no property dropdown (or the track has its own label). The standard strip log (`TracePlot`) keeps its dropdowns and mode bar clear of the chart: a gap below the controls and a 28 px top margin, where the dropdown used to sit on the shallowest data. Both strip logs share one settings menu, so they offer the same options.
- Tool UI 3D scene payloads are typed layer by layer. Hole traces, colour intervals, strip logs, structural measurements, blocks, block colour scales, raster overlay bounds, the saved camera view and each layer's options now have a schema matching what the scene draws, with field descriptions for the model and TypeScript types (`BaselodeSceneHole`, `BaselodeSceneStructure` and others). A malformed layer is rejected with the field that is wrong, such as `drillholes.holes.0.points.3.z`, instead of drawing an empty or broken scene. Rows and options keep keys the schema does not name. Results that drew before may now be rejected when: a hole has no `id` or no `points`; a coordinate is a string; `selectedAssayVariable` is given without `assayIntervalsByHole` (holes were drawn uncoloured); a strip log's `holeId` matches no hole id exactly (the log was not drawn), its `depths` and `values` differ in length, or fewer than two depths have values (the log was not drawn); a block has no `x`, `y` or `z` (the scene drew it at 0), including blocks that use the legacy `center_x` and `size_x` names, which the block model loaders already rename; a block size or option is out of range; drillhole `palette` or `categoryColorMap` colours are not hex (they were drawn grey or black); `bins` is above 64; or overlay bounds do not increase, or give `width` or `height` without both being positive (the overlay failed to draw). Python's `validate_tool_ui_payload` checks the same rules. Holes whose points lack `md` now get measured depths along the trace, as the tubes always did, so structural discs and strip logs on them land on the drawn hole. Drillhole colour intervals with a null or blank numeric value are now drawn as no data, instead of as zero. 3D strip logs on a trace that starts below md 0 now line up with it: the first point's depth sits at the collar.

- Tool UI payload sizes. Each widget has a recommended largest size, because results go into the chat transcript and usually back into the model's context: 1,000 strip-log rows, 2,000 chart rows, 40,000 raster cells per band, and for the 3D scene 200 holes, 20,000 trace points, 50 strip logs, 2,000 structural discs and 20,000 blocks. They are guidance, not checks: larger payloads still validate and draw. The numbers are in `BASELODE_TOOL_UI_SIZE_LIMITS` and Python's `baselode.tool_ui.limits.size_limits()`, and in the field descriptions the model sees. `sampleBaselodeToolUiRows` keeps a seeded random sample of rows in order, and `mergeBaselodeStripLogPoints` merges neighbouring strip-log intervals, never across an unsampled gap (length-weighted numbers, the category covering the most depth, with a `categorical` option for numeric codes); Python's `sample_rows` and `merge_strip_log_points` pick exactly the same rows. The Python builders take `max_rows` (charts) or `max_points` (strip log) and warn with `ToolUiSizeWarning` when a payload is over the recommended size without one. `GeophysicsRaster.to_tool_ui_payload()` now block-averages to 40,000 cells by default instead of 160,000, which made payloads of about 1 MB.
- Python Tool UI support, `baselode.tool_ui`: `tool_definitions()` and `tool_ui_json_schema(kind)` give Python backends the same model tool definitions as JavaScript's `getBaselodeToolDefinitions()`, read from `tool_ui_definitions.json`, which is generated from the JS schemas (`python scripts/sync_tool_ui_definitions.py`). `validate_tool_ui_payload(kind, payload)` lists what a widget would reject, by field, and `check_tool_ui_payload` raises `ToolUiPayloadError`; they need the new `toolui` extra (`jsonschema`). Builders make strip log, scatter, histogram, box, violin and ternary payloads from DataFrames. A test parses Python's payloads with the widgets' own zod schemas.
- Tool UI looks right in dark apps and has one card style. Without a `template` (or, for the 3D scene, `background`), each Tool UI now follows the app showing it: a `dark` or `light` class on an ancestor, `<body>` or `<html>`, else the page's `color-scheme`, followed live as any of them change. Before, every Tool UI drew light, so a dark chat showed white blocks. The scatter, histogram, box, violin and ternary Tool UIs render in the same card as the strip log and 3D scene, with the title in the card header instead of inside the chart. On screen the chart paper is transparent so the card shows through; images downloaded from the mode bar keep the template background. The `--baselode-tool-*` palette moves from inline styles into `baselode/tool-ui/style.css`, keyed on `data-baselode-theme`, so the documented CSS overrides now take effect (the inline styles beat them before). New frame hooks (`--baselode-tool-radius`, `--baselode-tool-surface`, `--baselode-tool-shadow`, `--baselode-tool-backdrop` and others) restyle every card. The loading placeholder shimmers, and the assistant state cards (running, error) take the same light or dark as the cards. Grouped box and violin plots fill each group in its own colour; before, every group was filled with the template's amber. On a dark chart, ungrouped analytics traces default to the dark palette's soft ink instead of slate, which barely showed; a `markerColor` still wins. Titled plots keep their title in images downloaded from the mode bar. The ternary legend sits right of the triangle, outside the plot, instead of on the top axis title, and the top margin leaves room for that title.
- `baselode-style` gains an opt-in liquid glass scheme (`glass.css`, included in `index.css`): `class="glass"` on `<html>`, with or without `dark`, or on any container. Surfaces turn translucent and frosted with a specular rim and soft depth, and the shared widgets, `baselode` panels and Tool UI cards follow, with their charts, tracks and viewers on inset glass panes and the Plotly legend, mode bar and hover labels in glass on screen; `.glass-surface` and `.glass-pill` style your own elements. CSS only, with near-opaque fallbacks without `backdrop-filter` or with reduced transparency. The look follows Liquid Glass UI (MIT) without its WebGL refraction. In the default look, Tool UI cards take the Baselode fonts and square corners. Demo: a glass switch beside the sun/moon theme switch.
- Tool UI: `getBaselodeToolDefinitions()` returns a ready-made tool definition for each widget (name, description and JSON Schema of the payload), for Claude, OpenAI, MCP and other model APIs. `getBaselodeToolUiJsonSchema(kind)` returns one schema, and every Tool UI schema field now has a description. Exported from `baselode/tool-ui`, `baselode/tool-ui/registry` and the server-safe `baselode/tool-ui/contracts`.
- Block models: missing values (empty cells, `NA`, `N/A`, `NaN`, `null`, `-`, non-finite numbers, and values outside a categorical scale) are drawn in the no-data grey, and `calculatePropertyStats` leaves them out, so a grade column with `NA` cells keeps a numeric scale. The tokens match exactly, so codes such as `Na` stay real values, and a categorical scale that lists a token keeps its colour. Grades stored as numeric text keep their colour on a numeric scale, and values outside a fixed `min`/`max` take the end colours instead of wrapping round to the other end. Before, a missing grade took the colour of the lowest or highest grade. Colouring many categories is also much faster. The 3D Tool UI computes the colour scale when `blocks.stats` is omitted, instead of failing to draw.
- New `baselode-style` package (`javascript/packages/baselode-style`): the Baselode look as plain CSS, separate from the `baselode` library. It holds baselode-frontend's light and dark design tokens, document defaults and shared widgets (`import 'baselode-style'`; `class="dark"` on `<html>` selects dark). Not yet published to npm.
- Demo: restyled to match baselode-frontend. It uses `baselode-style` with Inter and Lexend, the frontend's sidebar and sun/moon theme switch, and tokens in place of the burgundy accent and hard-coded colours, so every page follows the light and dark themes. Map collars use the frontend's colour.
- The 3D HUD's plan-view mini-map shows the active section as a line across the full extent box, and a slab as a shaded band of its width. Before, in section view it showed only the camera and the orbit-pivot cross, so it wasn't clear which section was displayed. `getHudState()` gains a `section` field (`null`, `{ kind: 'section', axis, position }` or `{ kind: 'slab', axis, position, width }`).
- Drillhole tubes keep their colours when you zoom in. The lit tubes went through ACES tone mapping and took the room environment at full strength (three.js ignores a material's `envMapIntensity` unless it has its own `envMap`), so they looked pale next to the unlit lines used when zoomed out: median saturation 0.24 against the lines' 0.53. The tube material now skips tone mapping and uses the scene's environment at its intended 0.7, giving 0.43 at the same brightness. `createDrillholeTubeMaterial` accepts `envMap`.
- Structural CSVs keep blank dip and azimuth cells as missing. `parseStructuralCSV` and `parseStructuralPointsCSV` read them as 0 (`Number('')` is 0), so every unmeasured row became a 0° reading: tadpole logs drew them all on the 0° line, the 3D scene drew them as horizontal discs, and callers deriving orientation from alpha/beta skipped them as already measured. Rows with a blank depth are now dropped instead of being placed at 0 m.
- `buildTadpoleConfig` pins its dip axis to [-2, 95], as Python's `plot_tadpole_log` does (widened to [-95, 95] for negative dips). It used autorange, which collapsed to one tick when every dip was equal.
- Demo: clicking a structural disc on the 3D page shows the measurement (type, hole, depth, dip, azimuth, comments) under "Structure selected". Before, it showed an empty "Drillhole selected" panel, because the scene reports disc clicks through the drillhole click handler as `{ type: 'structure', ... }`. The demo also passes the GSWA sample's `defect` code as `structure_type`, with a colour for each of the ten most common codes on the drawn holes (rarer ones stay grey, so no two codes share a colour), so discs are labelled and coloured by type instead of all grey.
- Python strip logs leave room for their depth and value axes again. Python used a 4 px margin on every side, so with the default Baselode template the tick labels and the depth title were cut off; it now uses the same defaults as JavaScript (42 px left and 36 px bottom margins, a left margin that grows to fit the depth labels, 11 px axis titles, x-axis title 6 px below the ticks). These strip-log defaults, the assay colour ramp (`ASSAY_COLOR_PALETTE_10`), the multi-series colorway (`MULTI_SERIES_COLORWAY`) and the no-data and presence colours are now defined once in `baselode_style.json`; Python gains `baselode.colours.NO_DATA_COLOUR` and `PRESENCE_COLOUR`. Tadpole logs in both packages (`plot_tadpole_log`, `buildTadpoleConfig`) hover the nearest head (`closest`), so every reading, including two at the same depth, can be inspected; before, they inherited the template's `x unified`, which picked readings by dip and could show another depth's measurement. The 3D scene's quantile legend (`getDrillholeLegend()`) lists only bins that hold a value: repeated values used to produce several identically labelled entries in different colours, though every such value took the first one's colour. Its range labels also gain decimals when bin edges are close together (0.100 – 0.101 rather than 0.10 – 0.10). The Dash demo draws its charts with the Baselode template instead of `plotly_white`, and its 3D legend is the scene's own (`getDrillholeLegend()`). Before, the legend showed a blue-to-red ramp with equal-width ranges, which matched neither the magma colours nor the value ranges the holes were drawn with.
- Demo: a page that fails, such as a 3D page on a browser without WebGL 2 (three.js has needed it since r163), shows a message and leaves the menu working, instead of blanking the app.
- Chart titles show on plotly.js 3. plotly.js 3 ignores layout, axis and legend titles given as plain strings, so several strip logs lost them: the tadpole log's "Dip (°)" and "Depth (m)", the depth axis of the multi-assay, two-curve fill and composition logs, and the chart titles of the structural and composition logs. Every layout the library builds now uses title objects (`{ text }`), which plotly.js 2 also accepts. Strip-log chart titles also push the compact top margin open (`title.automargin`) instead of being cut off.
- Block models and terrain keep their colours on current three.js. three.js 0.183 also lights `MeshLambertMaterial` from `scene.environment`, which `Baselode3DScene` sets, so merged block meshes and terrain were lit twice and looked washed out. Their materials now skip three.js's image-based lighting step and render exactly as they do on three.js 0.162. Polygon grade blocks (`addGradeBlocksToScene`) use `MeshStandardMaterial`, which three.js 0.183 shades somewhat brighter than 0.162; that is three.js's own change and is unchanged here. Repository: the library and the React demo are one npm workspace with one lockfile at the repo root, so they install together and use the same versions of shared packages. The demo moves to React 19, three.js 0.183 and Plotly 3.4, the versions the library is tested with, and its Vercel build no longer builds the library first.
- Python geophysics input checks reject an integer too large for a float (such as `10**400`) as out of range, instead of raising `OverflowError`. Observations, crossovers, alignment, gridding, equivalent sources and corrections were affected. Internally, the repeated portable-number, deep-copy and `producer` helpers in the geophysics modules, and the repeated finite-number reader in the JavaScript loaders and views, now each live in one place.
- Repository housekeeping. The release workflow now runs the same checks as a pull request, by calling `ci.yml`, before it tags a release, so releases are gated on Python 3.10 and 3.12, the strip-log visual check and both package builds. The data-model schema is committed once, at `javascript/packages/baselode/src/data/baselode_schemas.json`. The Dash demo's 3D bundle (`npm run build:module`) is a single file again, and the same command now refreshes the demo's stylesheet from the library build.
- The light and dark Plotly templates and palettes are defined once in `baselode_style.json`, which both packages load (canonical copy in the Python package; `python scripts/sync_shared_json.py` copies it to JavaScript). The dark templates now match:
  - **Python `baselode-dark`** takes the light template's typography and axis lines: Inter, system-ui at 12 px (titles 14 px, title at x = 0.05), and visible x and y axis lines. Before, it used 14 px text, 22 px left-anchored titles and no axis lines.
  - **JavaScript `BASELODE_DARK_TEMPLATE`** gains Python's dark backgrounds for ternary, polar and 3D plots. Before, dark ternary plots drew on a white triangle that hid their light points.
  - **JavaScript axis titles** are now 12 px in both templates, matching Python. The templates always specified 12 px, but under the `title_font` key, which plotly.js ignores, so plotly.js used its default of 14 px. They now use plotly.js's `title.font`.
- Structural strip logs (structure intervals, comments, point log, depth annotations, dip / azimuth) show their axis titles again, such as "Depth (m)" and "Dip (°)". They now share the drillhole strip-log layout defaults, which accept string titles; the structural copy spread a string title into single characters, which hid it.
- **Breaking (JavaScript):** `GEOLOGY_DESCRIPTION` is removed. Geology free text is the `comments` column in both packages, as Python already did: source columns such as `geology_description`, `geology_comment`, `lithology_comment` and `description` now load as `comments`. Use `COMMENTS` in place of `GEOLOGY_DESCRIPTION`.
- The Python and JavaScript packages now share one column contract, generated from Python into `baselode_schemas.json` by `python -m baselode.datamodel.regen_schemas`. JavaScript reads its default column aliases, hidden and comment column names and strip-log chart options from it, and a test checks every JavaScript data model against the generated table schemas. Differences this fixed:
  - Python now recognises `strike`/`str` and `declination`/`dec` (new `DECLINATION` constant in both packages).
  - JavaScript collars gain `hole_type`.
  - JavaScript strip logs hide `_source`, `companyholeid_x` and `companyholeid_y`, so the demo no longer shows empty `_source` tracks.
  - JavaScript also maps `comment` and `structcomment` to `comments`.
  - When several source columns map to the same name, both packages keep the value from the highest-priority column that has one: a column named in your `source_column_map` / `sourceColumnMap` first, then the default aliases in list order (so `geology_description` beats the generic `description`). Blank or whitespace-only text counts as no value. Before, JavaScript kept the last column even when it was empty, and Python kept the first column in the file, even when it held an empty string.
  - The geology model includes `comments` in both packages, so loading with `keep_all=False` / `keepAll: false` keeps the free text.
- Python `load_geology(flat=False)` takes long-format values from `geology_value` or `value` before free-text `comments`, so a `description` column no longer replaces the geology values. Comments are no longer part of the interval key, so an interval whose rows carry different or missing comments stays one row; it keeps the first comment. A `description` column is used only for the interval's `comments` (when `comments` is empty), never as an attribute value.
- The Python package now reads its geophysics colour scales from `geophysics_color_scales.json`, the same file the JavaScript package ships, instead of a hardcoded copy; the scales are unchanged. The 39 shared geophysics JSON files now have one canonical copy in the Python package, with `scripts/sync_shared_json.py` to update the JavaScript copies and one test that checks every file is byte-identical.
- Python dependency tidy-up. `shapely` is now a declared dependency (`baselode.extent` imports it; it was previously only installed through geopandas). `GradeBlock` and `GradeBlockSet` are plain classes instead of dataclasses, following the repository's no-annotations rule: constructor arguments, defaults and repr are unchanged, but instances now compare by identity. Before, comparing two blocks with array vertices raised an error. `environment.yml` now installs from the same requirement files as pip, and the extras table in the docs lists every extra.
- Terrain, block models and the IDW volume keep sub-millimetre precision at projected coordinates (northings of several million metres), as drillholes already did. Float32 rounds those coordinates to about half a metre, so surfaces and blocks could sit up to 0.5 m off and jitter as the camera moved. Terrain and merged block meshes now store vertices relative to the centre of their bounds and carry that offset in `mesh.position`; world placement and picking are unchanged. **If your code reads `terrain.mesh.geometry` or block-mesh positions as world coordinates, add `mesh.position` (or apply `mesh.matrixWorld`).** `setBlocks` still auto-centres by default. The IDW volume shader now gets the camera and depth transform in box-local units, computed in double precision, instead of subtracting world-scale values on the GPU.
- Internal cleanup in the JavaScript visualisation code, with no change in behaviour or public API. Unused per-segment drillhole colouring helpers left over from before packed textures were removed; they were not reachable through the package exports. The 3D layers now share one `disposeObject3D` routine to free GPU resources, and nested multi-material meshes are now disposed in full. The six Tool UI plots share one template resolver, and `PlotlyChart` and `PlotPanel` share one Plotly hook.
- Draw structural discs in one call. `buildStructuralDiscs` now returns a group holding one `THREE.InstancedMesh` (a colour per instance) instead of one mesh per measurement, so a scene with 3,000 discs makes one draw call instead of up to 3,000 (the demo's 491 discs took up to 356 calls a frame, now 1). Instances are kept back to front as the camera moves (`sortStructuralDiscs`, called by `Baselode3DScene`), each disc's back faces drawn before its front faces as three.js did per mesh, and positioned relative to the first disc so map coordinates keep their precision. Other transparent layers (rasters, volumes, transparent blocks) now sort against the discs as one set, by its centre, rather than between individual discs. Read a hit's measurement with `structuralDiscAt(hit)`; the mesh's `userData.structures` holds every measurement. Hover, click and the selection outline behave as before.
- Faster hover and click picking on terrain and block models. Terrain surfaces and merged block meshes raycast through a two-level index of triangle chunks and test only the chunks the ray reaches, with three.js's own triangle test, so hits are identical to before. A 300 × 300 terrain (179,000 triangles) takes 0.07 ms a ray instead of 9.4 ms, and a 99,000-triangle block model 0.16 ms instead of 4.7 ms (Node). The index is built on first pick (a few milliseconds) and rebuilt when the geometry changes.
- Trimmed peer dependencies. `react-dom` is no longer a peer: `baselode` never imports it (a React app still installs it to render). `zod` is now an optional peer, needed only by the Tool UI entry points (`baselode/tool-ui`, `baselode/tool-ui/registry`, `baselode/tool-ui/contracts` and `baselode/assistant-ui`): install it yourself if you use them. The main, `extent` and `geophysics` entries never load it. `geotiff` stays a regular dependency: it is loaded only on demand, so it adds nothing to bundles that don't read GeoTIFFs, and making it a peer would break bundler builds that never call it. `three-viewport-gizmo` stays a required peer, because the 3D scene imports it directly.
- The IDW volume renders on GPUs that cannot filter 32-bit float textures (without WebGL's `OES_texture_float_linear`, common on mobile), where it used to draw nothing. On the first render `IDWVolumeRenderer` checks for the extension. Where it is present, the exact float texture with hardware filtering is unchanged (the demo IDW page is pixel-identical to before). Where it is missing, the texture is sampled nearest and filtered in the shader from the same exact values: in block mode the demo renders pixel-identical to hardware filtering, and in smooth mode it differs on 224 pixels by at most 14 colour levels, from the GPU's lower-precision filter weights. No-data voxels are handled as before, and no extra packing work runs on the main thread.
- `Baselode3DSceneToolUI` keeps one scene, and one WebGL context, per mount and applies prop changes through the scene's setters instead of rebuilding it; a new `camera` object with equal values does nothing. `Baselode3DScene.dispose()` releases its WebGL context straight away and is safe to call twice, and the baked room environment's geometry is freed. Plotly charts with WebGL traces (such as scattergl) release their contexts when purged. Switching between the demo's chart and 3D pages now keeps 3 WebGL contexts alive instead of adding 4 per round until Chrome starts dropping them. In walk mode, fitting the view (such as `focusOnLastBounds()`) now keeps the direction the camera faces instead of turning toward the orbit target left behind while walking, and switching to walk mode no longer tilts a straight-down view. Resetting the view and switching projection work while a slice is active (only a section takes over the camera).
- Build IDW voxel grids much faster and off the main thread. `IDWSampler` and `buildVoxelGrid` use a typed-array spatial index and nearest-neighbour selection with bit-identical results (on the demo's 96³ grid, 1.1 s instead of 6.2 s in Node; 5,000 samples at 96³, 17 s instead of 121 s). For an `IDWSampler`, `buildVoxelGrid` runs in a Web Worker bundled inline (no bundler or asset setup), loaded only when first used, and falls back to the main thread with the same values if a worker cannot start (such as under a Content-Security-Policy without `blob:` workers); `{ worker: false }` opts out. `IDWSampler` now reads sample coordinates and values when they are passed in: after changing a sample in place, call `setSamples` again. Main-thread builds yield every ~12 ms instead of every 4,096 voxels. On the demo IDW page a 96³ rebuild takes 0.5 s instead of 3.1 s with no dropped frames. A cancelled `buildVoxelGrid` marks voxels it never computed as no data instead of zero. `IDWVolumeLayer.rebuild` keeps only the latest build's grid when builds finish out of order, and the demo IDW page cancels a superseded build (stopping its worker) as soon as a setting changes.
- Load the 3D scene and geophysics raster Tool UIs on first render from the `BASELODE_TOOL_UI_CONTRACTS` registry and the `baselode/assistant-ui` toolkit, so 2D-only chat UIs no longer load three.js. A histogram through `baselode/tool-ui` drops from 71 KB to 25 KB gzipped of eager Baselode code (three.js excluded). The directly exported components are unchanged. Add `baselode/tool-ui/registry`, the registry without the direct component exports, for bundlers and unbundled loaders that would otherwise fetch three.js eagerly through `baselode/tool-ui`.
- Draw the 3D scene on demand instead of every animation frame: frames follow camera movement, animations, resizes, scene method calls and the exported scene-module functions (`requestRender()` for direct three.js changes, optional `idleRenderIntervalMs` refresh, `renderMode: 'continuous'`). On the demo drillhole view an untouched scene draws nothing (360 frames per 3 s before). Orbiting no longer glides after release (OrbitControls damping is off): the camera stops when you let go, so a settled view never redraws. The orbit pivot marker fades out in about 0.4 s instead of 1.3 s. The HUD no longer re-renders while the view is still.
- Load assay CSV files faster: hole requests made together (such as one per strip-log track) share one pass over the file, the hole ID lists are kept per file, and column headers are standardized once per file instead of once per row. On the 25 MB GSWA sample, loading the hole IDs and then four strip-log holes takes 2.5 s instead of 18 s, and the output is unchanged.
- Faster geophysics raster viewer controls. `GeophysicsRasterViewer` keeps each render stage (sorted band, colour positions, gradients, automatic z-factor, illumination, colours) until its own inputs change, so a slider recomputes only what it affects; colours are written without a per-pixel array. On a 1000 x 800 grid in Chrome, a sun azimuth or altitude change takes 0.21 s instead of 1.2 s, a shade strength or colour scale change 0.09 s instead of 1.2-2.1 s, and switching to histogram equalisation 1.0 s instead of 2.1 s. Rendered pixels are unchanged.
- Colour-by strip logs and drillhole trajectories no longer scan every segment or station per point: `assignCategoriesByDepth` uses two binary searches (same first-segment result, overlaps included), category traces group points in one pass, and `interpolateTrajectory` builds each hole's depths once and binary-searches them. For 10,000 points over 5,000 segments a colour-by strip log builds in 19 ms instead of 585 ms; results are unchanged.
- Pack drillhole colour textures by actual content instead of a fixed 1024 texels per hole. Each hole's colour row is stored at the coarsest resolution that keeps every interval boundary exactly, laid out end to end in textures up to the GPU's width limit, with half-float values when that changes no colour. On the demo drillhole page the interval texture drops from 2 MB (1024 x 500 floats) to 0.5 MB, and scenes with more holes than the GPU's texture width (16,384 in Chrome) now colour correctly instead of failing. Rendered colours are unchanged. A layer that packing would not shrink keeps one texture row per hole. `depthTexels` is now capped at 4,194,304 texels per hole, with a console warning when a request is reduced.
- Draw drillhole labels only when they are shown. Hole-ID label textures were drawn for every hole when the drillholes loaded, so 16,000 or more holes lost the WebGL context; now a label is drawn the first time it is shown, and of the labels in view at most 1,024 (the nearest to the camera) are shown and kept at once (`MAX_HOLE_LABEL_TEXTURES`). 20,000 and 50,000 holes load with labels on or off; the demo's labels render pixel-identically. `updateLabelSprites` now measures distances with the label group's world transform and ignores `opts.origin`; the label group must be positioned where its labels are drawn, as the library's drillhole scene does.
- Fewer Plotly redraws in strip logs and panels. `BaselodeStripLogToolUI` no longer redraws every track when its parent re-renders with new callback functions. Panels no longer re-plot when their default-selection effects change nothing (uncontrolled `useControllable` state ignores patches that change no value).

- Add native calibrated raw airborne radiometric processing from integer spectra through live-time/background/stripping/height/sensitivity corrections to K/eU/eTh, with conditional per-record covariance, signed quality flags, explicit calibration/acquisition guards, portable schemas/types/recipe replay and independent scientific tests.

- Add bounded model reliability and registered-raster processing ensembles with explicit seeded perturbations, saved member replay, partial-failure/coverage ledgers, empirical model/vector statistics and masked anomaly-stability maps. Include native contracts/types, scientific ambiguity/line-geology/edge tests and portable examples.

- Add bounded smoothed-Lp/logarithmic compact IRLS potential-field inversion with explicit starting models/epsilon paths, actual objective history, certified inner/outer gradients, bounded polishing/backtracking, native contracts/types and independent signed/compact/contact/multichannel regressions. Preserve portable diagnostics for exact-zero operators.

- Add exact total-field magnitude forward modelling and bounded nonlinear susceptibility/Cartesian-J inversion, analytic matrix-free Jacobians, explicit starts/zero-field guards, exact-versus-linear residuals, native portable schemas/types and scientific recovery/stationary-start tests.

- Add terrain-aware regular-grid matrix-free gravity/magnetics operators and bounded L2 TRF/LSMR inversion through Python3.12+ `scalable` extra, with native Python/JS schemas/validation, explicit terrain exclusion, shared work budgets, adjoint/convergence evidence and independent scientific regressions.

- Add native Python/JS context- and ID-aligned residual/misfit QC, explicit coverage and supplied-sigma weighting, group summaries, scaled numerical statistics and atomic portable schemas/types/replay.

- Add external magnetic rectangular-prism vectors, stable linear/exact total-field anomalies and magnetisation sensitivities through the pinned Python backend. Include native Python/JS validation, shared prism geometry, explicit permeability normalization, portable schemas/types/examples and independent magnetic-volume references.

- Add rectangular-prism gravity vectors/potential and density sensitivities through the pinned Python Harmonica/Choclo backend, with native Python/JavaScript portable validation, explicit conditioning limits, shared schemas/types/examples and independent interior/boundary physics checks. Pin Choclo 0.3.2 for Python 3.10 compatibility.

- Add native magnetic dipole vectors, linear/exact total-field responses after superposition, fixed-geometry moment sensitivities and explicit Cartesian/background contracts. Include portable schemas/types/examples, independent current-loop/high-precision validation and shared forward-model guards.

- Add native Python/JavaScript analytical point-mass and uniform solid-sphere gravity responses, exact fixed-geometry amplitude sensitivities, explicit local Cartesian/sign/unit contracts, compensated superposition, bounded atomic reports and portable schemas/types/examples.

- Add native polynomial regional/residual decomposition with explicit least-squares/Huber estimators, training exclusions, conditioning/convergence/work gates, model/history-preserving rasters and typed residual-to-spectrum workflows.

- Add native radial/directional spatial power-spectrum reports with explicit window/detrend normalization, Parseval/DC/Nyquist support diagnostics, typed observation-workflow report ports and shared Python/JavaScript schemas.

- Add native Python/JavaScript controlled magnetic grid microlevelling: inspectable directional Gaussian residual estimates, explicit geological protection and correction caps, current-grid history, shared schemas/types/workflows and independent signal-retention tests.

- Add native Python/JavaScript corrected radiometric grid stacking, guarded eTh/K, eU/K and eU/eTh ratios, and fixed-stretch K/eTh/eU ternary RGB. Include shared contracts, typed APIs, pointwise workflows, explicit masks/units and source uncertainty lineage. Complete the typed workflow operation names for prior Bouguer/terrain stages.

- Add explicit-density land Bouguer plate and bounded finite-zone signed-prism terrain corrections, density sensitivity, saved workflow integration and portable native history. Python numerics; JavaScript contracts/types/replay. Terrain pins the existing optional Harmonica extra to 0.7.0.

- Add native supplied gravity tide effects, absolute base tying/piecewise-linear
  loop drift and repeat-station QC in Python/JavaScript. Explicit calibration,
  coverage/quality/history gates and per-channel datums preserve other readings;
  calibrated relative values stay distinct from absolute observed gravity.

- Add optional WGS84/GRS80 full-gradient normal gravity, height sensitivity and
  guarded absolute-observation subtraction. Distinct gravity_disturbance field,
  model/context/history bindings and workflow registration preserve reduction
  semantics; JavaScript exposes shared contracts and native ledger replay.

- Add declarative observation-to-grid/derived-product workflows in Python and
  JavaScript: registered typed ports, explicit QC gates, structural preflight,
  atomic final outputs, bounded audit reports and preserved native correction
  history. Optional numerical IGRF workflows execute in Python; shared contracts
  make that backend requirement explicit before execution.

- Add native WGS84 geographic/UTM observation reprojection in Python and JavaScript,
  preserving correction history and historical levelling context. Explicit event
  bindings, atomic coordinate-domain checks, shared schemas/types and source
  lineage connect geographic IGRF output with projected crossover/gridding APIs.

**Crossover QC and fixed-reference line levelling (TRK-545)**

- Native Python/JavaScript crossover analysis provides bounded projected/local segment intersections, source interpolation, shared-vertex deduplication and explicit geometry/elevation support diagnostics.
- Guarded magnetic levelling holds specified references fixed and applies one constant target-line bias only after coverage/correction/residual gates pass. Model/context bindings, historical mask counts and source lineage preserve traceability. No network/polynomial/microlevelling or uncertainty propagation is claimed.

**Calibrated magnetic heading bias (TRK-542)**

- Native Python/JavaScript heading-bias subtraction uses a supplied circular calibration table, explicit north-reference/angle/sign conventions and bounded angular support. Exact nodes and north-seam interpolation are supported; incomplete heading coverage commits no observations or event.
- Supplementary SHA-256 binds the model and heading metadata/extra inputs alongside existing observation bindings, including through later lag masks. Source uncertainty remains in remappable lineage. No inferred heading, calibration fit, frame conversion or full aircraft compensation is claimed.

**Magnetic survey lag correction (TRK-541)**

- Matching native Python/JavaScript APIs apply a calibrated scalar time lag with an explicit sign convention, per-segment linear interpolation, gap checks and reject/mask coverage. Geometry/time, records/order, missing targets and other channels are retained; unsupported originals are archived when masking is selected.
- Shared parameters/types and bound correction history prevent repeat application. Historical ledger counts remain valid across later masks, with source uncertainty retained in remappable lineage. No inferred lag, spatial sensor-position correction, operation reordering or uncertainty propagation is claimed.

**IGRF14 reference fields and guarded scalar removal (TRK-540)**

- Optional Python `baselode[magnetics]` calculates dated WGS84 reference vectors and scalar intensity using verified local IGRF14 coefficients. Explicit UTC/ellipsoidal-height conventions, decimal-year interpolation, model provenance and bounded execution accompany independent official-model regression tests.
- Guarded total-field removal preserves missing readings, records a bound application event and relabels the result magnetic_anomaly. Shared JavaScript schemas/types and ledger replay support Python execution; no JavaScript numerical backend or uncertainty propagation is implied.

**Correction ledger and guarded magnetic base correction (TRK-539)**

- Matching Python/JavaScript correction history APIs record evidence-backed per-channel states, legacy aliases and immutable application events with shared SHA-256 data bindings. Unknown/applied history, stale data, conflicting summaries and repeat IDs prevent accidental reapplication.
- Magnetic base correction subtracts synchronized, linearly interpolated variation relative to an explicit nT reference. Both survey and base histories must be unapplied; missing/null/excessive-gap/exterior coverage prevents an atomic application. Outputs retain full-resolution observations, proposals, parameters and persisted provenance; uncertainty is not propagated. JavaScript APIs use asynchronous native Web Crypto.

**Elevation-aware equivalent sources (TRK-537)**

- Optional Python Harmonica adapter fits scalar magnetic/gravity anomalies at measured XYZ, predicts a common height, and returns support, residuals, backend/source geometry and persisted lineage. Explicit vertical context, depth/damping, duplicate and extrapolation policies accompany bounded execution. Line/block holdouts refit after XY/buffer exclusions; candidate ranking requires complete coverage.
- A versioned JSON runner returns full-resolution raster payloads. JavaScript exposes shared schemas and TypeScript request/report contracts; numerical execution is explicitly Python-only. No downward continuation or geological inversion is claimed.

**Geophysics scalar raster alignment (TRK-536)**

- Matching Python/JavaScript align/match APIs provide explicit nearest/bilinear resampling, rotated affine grids and bounded horizontal reprojection, with per-band support, footprint and coordinate-valid masks. Categorical codes require nearest; local grids require frame/units; datum changes require backend acknowledgement. Field units/correction declarations and flat input lineage are preserved. No vector/height conversion, antialiasing or uncertainty propagation is claimed.

**Geophysics baseline gridding and spatial validation (TRK-535)**

- Matching Python/JavaScript nearest/IDW observation gridders return full-resolution field/support/count/distance/extrapolation rasters, with explicit support radius, duplicate policy and XY-only elevation treatment. Line/block holdout validation excludes colocated/buffered training observations before fitting and reports coverage with paired-only errors. Inputs, units, correction declarations and persisted grid lineage are retained.

**Geophysics observations and survey QC (TRK-533)**

- Portable versioned line/station observations and non-destructive QC in Python/JavaScript: acquisition-order segments, missing readings/positions, coincident XY locations, time reversals/gaps, caller-defined speed/clearance thresholds, window-median spike candidates and repeat-station statistics. Explicit context, coverage, correction-state preservation and resource limits accompany the report.

**Geophysics operation catalogue and workflows (TRK-532)**

- Discoverable geophysics operation contracts and versioned in-memory workflow validation/execution in Python and JavaScript, with a reproducible magnetic-grid regional/residual/edge recipe, explicit scientific context, resource limits and persisted execution history.

**Embedded geophysics lineage (TRK-530)**

- ERS and GeoTIFF writers embed versioned JSON provenance by default; readers restore processing steps, source references and non-transport metadata, exposing the manifest under the reserved `metadata.baselode_provenance` key. Explicit writer opt-out supports metadata-free exports.
- Repeated saves avoid recursive manifest nesting; binary operations merge flat, deduplicated input graphs. Source URL credentials/query fragments are stripped, and stale format-specific fields remain historical rather than current. Band selection records its view; raster arithmetic preserves both input histories. GeoTIFF band descriptions and unit XML entities round-trip correctly.
- Compatibility: writers now require JSON metadata by default; `include_provenance=False` / `includeProvenance:false` restores the old metadata-agnostic export behaviour. Raster arithmetic offers the same opt-out for opaque in-memory metadata and marks omitted lineage explicitly.
- Reader compatibility: malformed/future manifests still fail by default, with an explicit read opt-out that marks the ignored history. Current in-memory source locators retain their original spelling/credentials; persisted source references are sanitized.
- JavaScript GeoTIFF band names now use stored GDAL descriptions. When absent, names retain the output-order `band_1`, `band_2`, ... fallback, including selected bands.
- Invalid/non-JSON metadata and malformed/unsupported manifests raise errors; both languages share the version 1 format. The record identifies the exporter and dtype; it does not authenticate data or execute a workflow.


**Geophysics processing contracts (TRK-526, Milestone 0 first increment)**

- Derivatives and analytic signal now update per-band units (for example `nT/m`, `nT/m^2`); tilt is labelled `degree`. Unknown local distances use `coordinate_unit`.
- Scientific filters and enhancements now reject geographic/geocentric CRSs, angular units and conflicting CRS/unit metadata. Reproject geographic data first. Display and sampling remain available. Distances continue to use native linear coordinate units.
- Compatibility: CRS identifiers/definitions unavailable to a processing CRS engine now require explicit linear `metadata.crs_units`; missing units cause an error. This includes JavaScript EPSG:3577/EPSG:2193 rasters and GeoTIFFs without a linear-unit GeoKey. Python can resolve more CRS definitions through pyproj; both engines honour explicit linear units for unresolved external definitions. No distance unit is guessed from an unknown identifier.
- GeoTIFF readers retain per-band units, including when selecting or decimating bands.
- Python and JavaScript share regression fixtures for derived units as well as numerical values.

---

## v0.1.71
**Saving and editing geophysics grids (TRK-520)**

- Write grids: Python `write_ers`, `write_geotiff` and `save_raster` (by extension), and JS `encodeErs` and `encodeGeoTiff` for saving from the browser.
  - ERS writing needs only NumPy and maps GDA94, GDA2020, AGD66/84 and WGS84 systems to ERS datums and projections.
  - JS writes its own float GeoTIFFs, because geotiff.js's writer stores only 8-bit samples.
  - Files from either language read back with `load_raster`, `readErs` / `loadGeoTiff` and GDAL. Committed JS-written fixtures are checked with GDAL in the Python tests.
- Edit grids:
  - `crop` to a box and `clip` to a polygon (with holes; GeoJSON or Shapely);
  - `combine` aligned grids or a grid and a number, for residuals (`combine(tmi, regional, "subtract")`) and scaling. It refuses grids on different cell layouts or CRSs;
  - `fill_gaps` fills dropouts with a smooth surface that honours the data, optionally only within `max_distance` cells of data.
  - JS: `cropGeophysicsRaster`, `clipGeophysicsRaster`, `combineGeophysicsRasters` and `fillGeophysicsGaps`, checked cell for cell against Python with the shared fixture.
- Each step is recorded in `metadata["processing"]`.

---

## v0.1.70
**Sampling geophysics grids at drill data (TRK-519)**

- New `sample_points`, `sample_table`, `sample_profile` and `profile_stations` in `baselode.geophysics`, and JS `sampleGeophysicsRaster`, `sampleGeophysicsRows`, `sampleGeophysicsProfile` and `geophysicsProfileStations`.  Read grid values at collars, surface samples, desurveyed trace stations or along a section line, by bilinear or nearest-cell interpolation.  Points off the grid or next to a gap give `NaN` / `null`, never an invented value.
- Points in a different CRS from the grid are reprojected first (pyproj in Python, proj4 in JS), so MGA collars can be sampled against a GDA94 lat/long grid.  A shared fixture checks Python and JS agree.
- JS CRS helpers move to a shared module that also registers GDA2020 / MGA2020, AGD66/84 / AMG and WGS84 UTM zones for proj4.  `transformCrsPoints` exposes the same reprojection, for laying out profile lines in a grid's own units.
- Docs: the Python desurvey pages referred to a `desurvey_holes` function that does not exist; they now show `minimum_curvature_desurvey` and the other per-method functions.  The JS tilt derivative is documented in degrees, as implemented.

---

## v0.1.68
**Geophysics enhancements (TRK-513)**

- Standard potential-field enhancements in `baselode.geophysics` (Python) and JavaScript: `vertical_derivative` (1VD / 2VD via `order`), `horizontal_derivative`, `total_horizontal_derivative`, `tilt_derivative`, `analytic_signal`, `upward_continuation` and `reduce_to_pole` (induced magnetisation; rejected within 15° of the magnetic equator).  JS mirrors them as `geophysicsVerticalDerivative`, `geophysicsHorizontalDerivative`, `geophysicsTotalHorizontalDerivative`, `geophysicsTiltDerivative`, `geophysicsAnalyticSignal`, `geophysicsUpwardContinuation` and `geophysicsReduceToPole`.
- JavaScript gains a radix-2 FFT port of the wavelength filters too (`geophysicsLowPass`, `geophysicsHighPass`, `geophysicsBandPass`) plus `processGeophysicsRaster`, so every operation runs in the browser.  A cross-language reference fixture checks Python and JS agree cell for cell.
- Shared Fourier core now derives map-axis wavenumbers from the affine transform, fits the detrend plane in centred cell indices, and mirror-pads evenly around the grid to a power-of-two size (previously all padding went after the grid, making isotropic operations slightly directional).
- New DOM-free `baselode/geophysics` package entry (with type declarations) exporting the raster, ERS / GeoTIFF and processing functions without React, Plotly or the DOM — for running Fourier processing of large grids in a Web Worker.
- Raster metadata records coordinate units in `metadata.crs_units` (degrees vs metres) for ERS and GeoTIFF sources.
- Fix: ER Mapper grids with `CoordinateType = LATLONG` (e.g. GSWA ERMapper_grids releases) are now georeferenced; both readers previously only recognised `LL`.
- `loadGeoTiff` accepts typed arrays, as its type declarations already stated.

---

## v0.1.67
**ERS reader hardening (TRK-393)**

- Python and JS ERS readers parse multi-line `Key = { ... }` brace lists (e.g. region `SubRegion` vertices) as newline-joined strings instead of failing.
- Translated ER Mapper datasets, which point at an image in another format rather than raw grid values, are rejected with a clear message; ECW-compressed images say so explicitly.

---

## v0.1.66
**JavaScript ERS reader and raster decimation (TRK-393)**

- New `readErs` / `loadErs` (plus `parseErsHeader`, `ersCrs`) port Python's `read_ers` to JavaScript: BIL, all cell types, both byte orders, `NullCellValue`, registration cell, datum/projection → EPSG.  `loadErs` fetches string header URLs.
- New `decimateGeophysicsRaster` and a `maxCells` option on `loadGeoTiff` / `loadErs` match Python's `GeophysicsRaster.decimate` (area-weighted).  ERS grids decimate straight from the file bytes and GeoTIFFs stream from tile-aligned chunks, so large grids never materialise at full resolution.
- New `geophysicsRasterFromBands` helper; rasters built from typed bands keep source-precision nodata.

---

## v0.1.65
**Geophysics rasters (TRK-393)**

- New `baselode.geophysics` package (Python): `GeophysicsRaster` and `load_raster`.  `.ers` paths use a native NumPy ER Mapper reader (`read_ers`) — no GDAL needed — supporting BIL, all integer/real cell types, both byte orders, `RegistrationCoord` / `RegistrationCell`, and Australian / WGS84 datum-projection → EPSG.  Other formats use rasterio via the new `raster` extra (`pip install baselode[raster]`).
- Gaussian / Butterworth `low_pass`, `high_pass` and `band_pass` filters by wavelength, nodata-safe, with processing provenance recorded in metadata.
- `hillshade` with azimuth, altitude and automatic vertical exaggeration (`hillshade_z_factor`); gradients follow the affine transform, so sun azimuth stays geographic on south-up, west-up and rotated grids.
- Shared colour scales (viridis, magma, inferno, plasma, cividis, turbo, diverging, rainbow, magnetic, terrain, grayscale) with relative, absolute and histogram-equalised stretches, plus RGBA `colourize`.
- `GeophysicsRaster.decimate()` (area-weighted, memory bounded by input size) and `to_tool_ui_payload()` for chat-sized viewer results; nodata is compared in the source dtype so float32 sentinels such as `-1e32` never become measurements.
- JavaScript: `createGeophysicsRaster`, `loadGeoTiff` (GDAL nodata, full ModelTransformation, PixelIsPoint, tie-point offsets), `renderGeophysicsRaster`, `geophysicsHillshade`, `GEOPHYSICS_COLOR_SCALES` and stretch helpers matching Python's output (shared reference fixture).  `geotiff` is now a package dependency.
- New `GeophysicsRasterViewer` component and `BaselodeGeophysicsRasterToolUI` (static, chat-sized by default) with colour bar, raster summary, cursor read-out, reverse palette, stretch and vertical-exaggeration controls; the Tool UI schema accepts `band`, `units`, `stretch`, `reversePalette` and `zFactor`.  Demo viewer gains a geophysics raster page.

---

## v0.1.64
**GSWA structural observations (TRK-471)**

- Documented the start-depth plotting contract for structural observations: `plot_tadpole_log` and `structural_to_tadpole` use the supplied depth column as-is (preserving GSWA conversion sets `depth = from`) and never infer a midpoint; only rows with depth, dip and azimuth are drawn.
- `structural_point` JSON schema now describes `dip` / `azimuth` as structural-plane dip and dip direction (not hole orientation).  New "Structural observations" docs page.

---

## v0.1.63
**Attribute promotion and JSON expansion (TRK-468)**

- New `baselode.datamodel.attributes.promote_attributes` promotes explicitly mapped long-form attribute records (`parent_id`, `attribute_id`, `name`, `value`, optional `modified_date`) onto unique parent rows, ranked by mapping `priority`, then newest date, then lowest attribute ID.
- Unmapped attributes go to an `attributes_extra` UTF-8 JSON column; `_attribute_records` keeps every source record and `_conflicts` / `attribute_clash_count` make every promotion decision auditable.  Strict validation of keys, priorities and ISO dates.  Helpers `normalize_attribute_name` and `json_scalar`.

---

## v0.1.62
**zod 4.6.6+ required (breaking)**

- The `zod` peer dependency is now `^4.6.6` (was `>=3.0.0`).  zod 3.x and 4.x before 4.6.6 are affected by GHSA-mrhx-c7xc-m3w5, and the Tool UI schemas already target the zod 4 API.  Upgrade zod before upgrading baselode.

---

## v0.1.60 – v0.1.61
**Local-grid plan view**

- New `createPlanView(container, options)`: a Canvas plan view for points in a local X/Y frame — no CRS, basemap or plotting-library dependency.  Equal-scale axes, pan / zoom-to-cursor / fit, hover read-out, scale bar and group legend.  Math helpers `fitPlanView`, `planToScreen`, `screenToPlan`, `zoomPlanView` and `panPlanView` are exported too.

**Contributing**

- Added `CONTRIBUTING.md` with contribution guidelines and a contributor licence agreement.

---

## v0.1.59
**GSWA flat SQL queries (TRK-446)**

- `build_assay_flat_query` and `build_surface_sample_assay_flat_query` in `baselode.adaptors.raw_gswa.queries` take `source_release="2025-10"` (default) or `"2026-05"` to match either GSWA database snapshot shape.
- The drill builder resolves the stable `HoleId` through a left join to `dbo_collar`, including when `HoleId` is explicitly projected.

---

## v0.1.58
**Licensing**

- The PyPI and npm packages now ship the root `LICENSE` including the Darkmine Section 7 additional permission (the PyPI package previously bundled plain GPLv3; the npm package had no licence file).

---

## v0.1.57
**3D viewer overhaul**

- All drillholes render as one merged tube mesh (single draw call) with seamless joints and end caps, optional constant-pixel width, and a screen-width line level of detail when tubes would be sub-pixel.
- Colour is resolved in the shader from a per-hole interval texture indexed by measured depth: narrow intervals survive sparse surveys, and changing attribute, palette or binning (quantile / linear / log, stepped or smooth) via `setDrillholeColorBy` never rebuilds geometry.
- Navigation: damped orbit with zoom-to-cursor and pivot-under-cursor, double-click focus, animated fit / presets, perspective ↔ orthographic toggle, Z-up first-person walk mode (replaces FlyControls), Blender-style keyboard map.
- Cube viewport gizmo with Z-up face layout, faces-only targets and hover feedback (new `gizmoSize` scene option); ground grid, extent box, depth-cue fog, collar markers and fading hole-id labels.
- New `Baselode3DHud` component: north arrow, scale bar, plan mini-map with camera footprint, cursor coordinates and key cheat-sheet.
- Geometry is stored relative to the bounds centre so projected coordinates keep float32 precision.

---

## v0.1.56
**Block models as a primitive (TRK-417)**

- New `BlockModelDefinition` (Python) / `createBlockModelDefinition` (JS): origin, base block size, extent, optional parent size, azimuth/dip/plunge rotation, CRS — with `local_to_world` / `world_to_local`, `index_to_world` / `world_to_index`, bounds / corners, and a JSON round-trip that also reads the legacy `*_meta.json` shape.
- Sub-blocking built in: blocks carry `i, j, k, ni, nj, nk` (base-cell index + extent) alongside `x, y, z, dx, dy, dz`; either encoding loads and the other is derived.  New `block` table in `baselode.datamodel` and the JSON schemas.
- `BlockModel` gains `validate()` (alignment, extent, overlap via cell walk, duplicate index, index consistency, parent containment), `regularize()`, `to_parent_blocks()` (mass-weighted means, majority categoricals, `fill_fraction`), `block_at()` / `sample_at()`, `select()` / `clip()`, `tonnage()` / `grade_tonnage()`, `diff()` (first cut at GH #16) and `save()`.  JS mirrors every operation as functions over `{ definition, blocks }`; a shared sub-blocked fixture with Python-computed expectations pins parity.
- Existing loader / stats / filter APIs and the legacy metadata fields are unchanged; `BlockModel(blocks, metadata)` keeps its positional signature (`definition` is keyword-only).

---

## v0.1.53
**Terrain surfaces in the 3D scene (TRK-395)**

- New `createTerrainSurface` and scene methods `setTerrain` / `clearTerrain` / `setTerrainOpacity` / `setTerrainVisible` / `getTerrain`: builds a height-grid mesh from an elevation grid + bounds in scene units, leaves NoData quads as holes, optional perimeter skirt, decimates to a `vertexBudget`, and never applies vertical exaggeration silently.  Malformed grids (ragged, degenerate, fractional dimensions) throw instead of rendering an empty surface.

---

## v0.1.52
**Desurvey and survey QA fixes (GH-96)**

- Every desurveyed trace now starts at the collar: when the first station is below 0 m its orientation is extended straight up, so a single deep station no longer gives a zero-length trace.
- New `midpoint_tangential` desurvey method (Python `midpoint_tangential_desurvey` + JS), registered on `DrillholeSet` in both languages.
- `validate_drillhole_db` gains `survey_null_orientation` (error) and `survey_no_usable_stations` (warning) checks; new fix helpers `drop_unusable_survey_rows` and `synthesise_collar_station` (Python + JS).  `fix_single_station_surveys` accepts `azimuth_col` / `dip_col`.
- `fix_overlaps` gains `precedence_col` / `precedence` to resolve interleaved sampling campaigns by dataset rank.
- Python support widened to `requires-python >= 3.10`.  `load_geophysics` no longer turns a blank `hole_id` into `"nan"` on pandas 2.x.

---

## v0.1.51
**3D sections and slabs (TRK-384)**

- New `SectionHelper` (orthographic vertical cross-section aligned to X or Y) and `SliceHelper` (movable finite slab, `setWidth` / `step`) for `Baselode3DScene`.  They preserve host clipping planes and are mutually exclusive.
- `Baselode3DControls` gains section / slice controls with a position overview map showing scene objects; the section camera follows the clipping plane and keeps pan and zoom.

---

## v0.1.50
**JavaScript desurvey API consolidation (breaking)**

- Removed `desurveyTraces`. Use `minimumCurvatureDesurvey` with canonical
  projected collar fields (`easting`, `northing`, `elevation`) and survey
  `depth` rows. The canonical API emits east/north coordinates and
  elevation-positive-up Z, matching the Python desurvey contract.
- Hole-ID joins between collars and surveys preserve the original case.
- The React demo and committed GSWA precomputed trace fixture now use that
  canonical path, removing the old visualization-only trajectory maths.

---

## v0.1.49
**3D categorical colouring (TRK-317)**

- Categorical attributes (e.g. geology) split each survey segment at interval boundaries, so sparse surveys no longer paint a whole segment with its dominant category.
- The assay-presence colour mode always renders as presence, even when the categorical flag is set.

---

## v0.1.46 – v0.1.48
**Row-object loaders (JS)**

- New `*FromRows` entry points accept already-parsed row objects (Parquet, Arrow, LAS, database results) without a CSV round trip — e.g. `parseAssaysFromRows`, `parseStructuralFromRows`, `parseDrillholesFromRows`, `parseGeologyFromRows`, `parseGeophysicsFromRows`, `parseBlockModelFromRows` and `parseUnifiedDatasetFromRows`.  `loadTable`, `loadCollars`, `loadSurveys`, `loadAssays` and `loadGeology` also accept row arrays.  Existing CSV functions are unchanged.

**Canonical export layer (Python)**

- New `baselode.export` (`write_project`, `normalize_table`): atomically writes matching CSV / Parquet tables plus a manifest.  Canonical identifiers (`hole_id`, `sample_id`, `project_id`, …) are exported as nullable strings, keeping integer spelling (`1001`, not `1001.0`); nested values are JSON-encoded.

**Desurvey robustness**

- Python desurvey ignores rows missing a hole ID, usable collar coordinates or usable survey measurements instead of failing; missing collar elevation defaults to zero.

---

## v0.1.45
**JavaScript `Extent`**

- New `Extent` class (also via the lightweight `baselode/extent` entry) mirroring Python: `fromBbox`, `toCrs` reprojection, `setCrs`, `center`, and deterministic GeoJSON via `toPolygon` / `toFeature` / `toFeatureCollection`.  Built-in definitions for WGS84, Web Mercator, GDA94 and MGA zones 49–58.
- Python `Extent.to_crs` now transforms all four corners, so projected envelopes are no longer clipped.

---

## v0.1.44
**assistant-ui integration (TRK-300)**

- New `baselode/assistant-ui` entry: `createBaselodeAssistantUiToolkit` registers Baselode's Tool UI renderers (strip log, 3D scene, scatter, histogram, box, violin, ternary) with assistant-ui under your backend tool names.  `@assistant-ui/react` is an optional peer dependency.
- New `baselode/tool-ui/contracts` entry exposes the Zod result contracts (`BASELODE_TOOL_UI_SCHEMA_CONTRACTS`, `parseBaselodeToolUiResult`) for server code without loading React, Plotly or Three.js.
- TypeScript declarations for the Tool UI, contracts and assistant-ui entries.

---

## v0.1.40 – v0.1.43
**Strip-log fixes and options**

- Fixed a Plotly draw / cleanup race in `TracePlot`, the Tool UI and panel wrappers when charts unmount or re-render quickly.
- Shared categorical colour maps: `TracePlot` point logs, structural plots (`colourMap`) and the 3D drillhole scene (`categoryColorMap`) honour a caller-supplied category → colour map.
- New `TracePlot` `config.depthRange` (`[from, to]`) pins a shared measured-depth axis across all display types.

---

## v0.1.38
**Strip-log track types and patterns (TRK-241)**

- New numeric chart geometries in Python and JS: heat-strip, plus stepped and filled line options (combinable), and per-track log scale (`log_scale` / `logScale`).  Legacy `colored-line` / `filled-line` / `step-line` strings still render.
- New tracks: two-curve fill, percent-composition, depth annotations, point log and split dip / azimuth (`plot_two_curve_fill`, `plot_composition_log`, `plot_depth_annotations`, `plot_dip_azimuth_log` / `buildTwoCurveFillConfig`, `buildCompositionConfig`, `buildDepthAnnotationsConfig`, `buildPointLogConfig`, `buildDipAzimuthConfig`), available as first-class chart types.
- Lithology hatch patterns on categorical bands (`LITHOLOGY_PATTERNS`, `resolve_pattern_map` / `resolvePatternMap`).
- `alpha_beta_to_dip_azimuth` / `alphaBetaToDipAzimuth` oriented-core conversion, validated against a shared reference fixture.
- Every track pins an identically padded depth axis so tracks of a hole line up; new "Start at 0" option (`start_from_zero` / `startFromZero`).
- Redesigned comments track (theming, text budget, hover); below-detection negatives floored at zero on area / colour geometries (raw value kept in hover); dark-template-safe structural palettes.
- `TracePlot` moves chart type, colour-by and toggles into a settings popover.
- Fix: `parseSurveyCSV` treats blank dip / azimuth cells as missing instead of fabricating 0° stations.

---

## v0.1.37
**Strip-log graded line, colour-by and multi-assay (TRK-224)**

- Graded (value-coloured) line chart type on the magma ramp; colour a numeric track by a separate categorical column (`color_by` / `colorBy`); multi-assay stacked line and bar tracks (`multi-line`, `multi-stacked`; Python `plot_multi_assay`).  Python, JS and Tool UI at parity.
- Bar tracks size each bar to its interval; hover is depth-unified (`y unified`).
- 3D drillhole camera stays in a Z-up orbit; legacy Y-up saved views are converted on restore.

---

## v0.1.35
**Drillhole QA: auto-fix interval overlaps + numeric-negative BDL handling**

- New `baselode.drill.validate.fix_overlaps` resolves three classes of interval overlap automatically — touching (snap `A.to` down to `B.from` within `touching_tol`), exact duplicate (drop), resampled superset (drop the coarser interval when finer rows fully cover it and their length-weighted mean ≈ the coarse value within `merge_tol`) — and leaves genuine value-conflicts in a `conflicts` frame for human review.  Pass `return_diagnostics=True` to also get a per-row audit log of every snap / drop / kept-conflict.
- `replace_below_detection_limit` now handles two BDL conventions in a single call: the historical `<X` string sentinels (unchanged) **plus** the GSWA / WAMEX numeric-negative encoding where a value `V < 0` means below detection at MDL = `abs(V)`.  New `strategy` kwarg switches the replacement rule — `half-mdl` (default), `mdl`, `zero`, or `nan` — without breaking the existing `sentinel_factor` API.  Opt out of the numeric-negative path with `numeric_negative_sentinels=False` when negatives are real signed values.

**Desurvey: traces emit RL elevation (breaking)**

- `_direction_cosines` had a sign flip that produced trace `elevation` as TVD (positive going down) rather than RL (positive going up).  Every `*_desurvey` function and `attach_assay_positions` now emit elevation following the standard right-handed +Z = up convention — a vertical hole from a 0 m collar lands at –100 m elevation at 100 m depth.  OMF / Leapfrog / Surpac and any standard +Z-up 3D scene now render holes correctly.
- Downstream consumers that were reading the trace `elevation` field will see a sign flip.  Code paths that compared `trace.elevation - collar.elevation == TVD` should switch to `collar.elevation - trace.elevation == TVD`.

**3D scene polish**

- `parseDrillholesCSV` (JS) standardises the source `md` / `survey_depth` / `measured_depth` column to the canonical `depth` field and now also copies it onto an `md` field on each output point, fixing a silent grey-on-grey colour-by failure for renderers reading `point.md`.
- Default `ASSAY_COLOR_PALETTE_10` swapped from a diverging blue↔red ramp to a magma-style sequential palette — low values fade into a dark scene background and high-grade samples pop as bright cream/gold.  `buildEqualRangeColorScale` and the 3D scene share this export so legend and geometry stay in lockstep.

---

## v0.1.34
**3D IDW interpolation volumes**

- New JavaScript primitives `IDWSampler` (pure scalar-field sampler backed by a `SpatialHash3D`), `buildVoxelGrid` (async voxel-grid evaluator with progress + cancellation), `IDWVolumeRenderer` (Three.js shader-based ray-march of a `Data3DTexture`), and `IDWVolumeLayer` (one-call wrapper that does the whole pipeline and returns a `THREE.Object3D` for the scene).
- Fragment shader writes `gl_FragDepth` at the first significant ray hit so opaque objects inside the volume (sample markers, drillhole traces) are correctly occluded behind the visible voxel surface and stay visible in front of it.
- Axis-aligned slice planes via `layer.setClipBounds(min, max)` in normalised `[0, 1]` box-local space; cheap uniform-only update, no voxel-grid rebuild.
- Live display knobs (`setOpacity`, `setThreshold`, `setBlockMode`) push straight through to the GPU.  IDW kernel parameters (`power`, `searchRadius`, `maxNeighbors`) trigger a rebuild with progress + cancellation.
- Demo viewer page at `/idw-volume` exercising the feature against a synthetic five-Gaussian-anomaly dataset.
- New "3D Interpolation Volumes" sections in the JavaScript guide + API reference.

---

## v0.1.33
**Interactive plot panels (TRK-119)**

- New React wrappers that bundle each analytics plot with its own pickers and toggles: `BaselodeScatterPanel`, `BaselodeHistogramPanel`, `BaselodeBoxPanel`, `BaselodeViolinPanel`, `BaselodeTernaryPanel`, `BaselodeStripLogPanel` and the N-up `BaselodeStripLogGrid`.  Each works uncontrolled or controlled (`value` + `onChange`) and is themeable via `--baselode-*` CSS custom properties.
- Exported helpers `detectNumericColumns`, `detectCategoricalColumns`, `defaultColorByColumn`.
- `TracePlot` controls use a fixed row layout so long hole IDs no longer overflow strip-log grids.

---

## v0.1.32
**JSON Schemas for the data model (TRK-112)**

- `baselode.datamodel` is now a package (existing imports unchanged) with `to_json_schema` / `to_json_schema_all`, generating Draft 2020-12 schemas (primary / foreign keys, units, descriptions, nullability) for every canonical table.
- JS ships the same document as `BASELODE_DATA_MODEL_SCHEMAS` with `getBaselodeSchema(name)`.

---

## v0.1.31
**Compositing extensions: hard-boundary + true-thickness**

- `composite_intervals` (Python + JavaScript) grows three new kwargs that preserve the existing soft-mode call signature:
  - `mode="soft"` (default) — the prior length-weighted overlap behaviour, now documented and named explicitly (matches the dhcomp / Leapfrog convention)
  - `mode="hard"` + `boundary_col` — composites reset at every change in the boundary column within a hole; no composite straddles a coded contact
  - `residual={"discard","add_to_previous","distribute"}` — how to handle a sub-`length` tail at the end of a hard-mode domain
- New Python primitive `composite_true_thickness(intervals, traces, value_col, ref_dip, ref_dip_azimuth, ...)` for economic compositing: composites span equal *true thickness* perpendicular to a reference plane.  Reports `length_md` + `length_true` per composite.  Python-only — depends on a desurveyed trace.
- JavaScript `compositeIntervals` mirrors the soft/hard modes (no JS true-thickness).
- Both implementations validate `method ∈ {average, sum}` and `length > 0` up front to fail loudly instead of producing nonsense (JS soft mode would have looped forever on `length === 0`).
- New "Compositing" sections in the Python + JavaScript guides and API references, with a comparison table against `dhcomp` and `PyGSLIB`.

---

## v0.1.30
**Analytics plots (TRK-52)**

- New JS config builders returning Plotly `{data, layout}`: `buildScatterPlotConfig`, `buildHistogramPlotConfig` (per-axis `log: { x, y }`, `barmode` overlay / stack / group, shared bin edges), `buildBoxPlotConfig`, `buildViolinPlotConfig` and `buildTernaryPlotConfig`, with categorical colouring that cycles `BASELODE_COLORWAY` for groups the colour map doesn't cover.
- Matching Tool UI components (`BaselodeScatterPlotToolUI`, `BaselodeHistogramPlotToolUI`, `BaselodeBoxPlotToolUI`, `BaselodeViolinPlotToolUI`, `BaselodeTernaryPlotToolUI`) and Zod schemas.  Demo viewer gains an Analytics page.

---

## v0.1.29
**Trajectory interpolation (TRK-108)**

- New `baselode.drill.desurvey.interpolate_trajectory(traces, depths)` / JS `interpolateTrajectory`: easting / northing / elevation (and azimuth / dip when present) at any downhole depth; out-of-range depths and unknown holes give NaN rows.
- `attach_assay_positions`, `attach_structure_positions`, `intervals_to_omf_lines` and JS `attachAssayPositions` now use linear interpolation instead of nearest-sample lookup (positions shift slightly, more accurately, at coarse trace steps).

---

## v0.1.28
**Desurvey cross-validation (TRK-117 / TRK-118)**

- Desurvey methods are now cross-validated against wellpathpy to ≤ 1 cm.
- `balanced_tangential` (Python + JS) now uses the canonical Walstrom form (average of direction cosines).  Behaviour change: positions on strongly doglegged holes can shift by centimetres to metres.

---

## v0.1.27
**`DrillholeSet` container (TRK-113)**

- New `DrillholeSet` (Python + JS) bundles collar, survey and named interval tables, delegating to the existing APIs: `validate()`, `desurvey()` (cached traces), and in Python `composite()` and `to_omf()`.

---

## v0.1.25
**OMF interop (TRK-111)**

- New `baselode.drill.omf` round-trips drilling data through Open Mining Format v1 (Leapfrog, Deswik, Micromine, …): `collars_to_omf_points`, `traces_to_omf_lines`, `intervals_to_omf_lines`, `build_omf_project`, `write_omf`, `read_omf`.  Requires the new `omf` extra (`pip install baselode[omf]`).  Python-only.

---

## v0.1.24
**Drillhole database validation (TRK-110)**

- New `validate_drillhole_db(collar, survey, interval_tables=None, ...)` / JS `validateDrillholeDb` returns a structured `{summary, issues}` report (never raises) covering duplicate hole IDs, single-station surveys, azimuth / dip range (`allow_full_circle` option), orphan intervals, negative lengths, intervals beyond max depth, gaps, overlaps and below-detection sentinels.
- Fix helpers in both languages: `fix_single_station_surveys`, `replace_below_detection_limit`, `normalize_azimuth`, `drop_orphan_intervals`, `swap_inverted_intervals`.

---

## v0.1.23
**Interval algebra (TRK-106)**

- New `baselode.drill.intervals` / JS equivalents: `interval_length`, `from_to_midpoints`, `detect_gaps`, `detect_overlaps`, `split_at`, `clip` and `merge_tables` (`intervalLength`, `fromToMidpoints`, `detectGaps`, `detectOverlaps`, `splitAt`, `clip`, `mergeTables`).

---

## v0.1.21 – v0.1.22
**Strip-log units and selector options**

- Strip logs show value units in the axis title, track header, selector and hover.  `BaselodeStripLogToolUI` accepts a `propertyMeta` map (`unit`, `sourceAttribute`); helpers `formatPropertyLabel`, `resolvePropertyLabelParts`, `derivePropertyMeta`.
- `TracePlot` gains `holeSelector` (hole, group + hole, or custom field), `showHoleSelect` / `showPropertySelect` / `showChartTypeSelect`, and keeps dropdowns visible when a hole has no data.  Dark-mode styling aligned with light mode.

---

## v0.1.20
**Raw GSWA adaptor**

- New `baselode.adaptors.raw_gswa` (columns, `convert`, `queries`, and `RawGswaApiClient` via the new `api` extra) converts raw GSWA data to the canonical baselode model.
- New canonical data-model fields (e.g. `datasource`, `hole_type`, `max_depth`, `surface_sample_id`, `project_id`, `crs`) in Python and JS, and a per-row `extra` dict column with `baselode.drill.data.bundle_extras`.

---

## v0.1.19
**Tool UI components**

- New `baselode/tool-ui` entry with `BaselodeStripLogToolUI` and `Baselode3DSceneToolUI`, Zod schemas (`SerializableBaselodeStripLogSchema`, `SerializableBaselode3DSceneSchema` and `safeParse…` helpers) and `baselode/tool-ui/style.css`.  Adds `zod` as a peer dependency.

---

## v0.1.18
**Licensing**

- Added GPLv3 Section 7 additional permissions for copyright holder Darkmine Pty Ltd.

---

## v0.1.17
**Geophysics logs and 3D strip logs**

- Downhole geophysics data model and loaders: Python `load_geophysics`, LAS via `baselode.drill.las.load_geophysics_las` (new `las` extra); JS `parseGeophysicsCSV`, `parseLasFile`, `geophysicsToStripLogs`.
- Floating 2D strip-log panels beside drillholes in the 3D scene (`setStripLogs` / `clearStripLogs`), background colour toggle and adjustable zoom sensitivity.

---

## v0.1.16
**Significant intercepts**

- New `significant_intercepts` (Python `baselode.drill.intercepts`) / `significantIntercepts` (JS) for drillhole assay intercept calculation.

---

## v0.1.15
**3D raster overlays**

- Georeferenced image overlays in the 3D scene: `createRasterOverlay`, `addRasterOverlay`, `removeRasterOverlay`, `setRasterOverlayOpacity` / `Visibility` / `Elevation`, `listRasterOverlays`, `clearRasterOverlays`.

---

## v0.1.14
**Core photo viewer**

- New `CorePhotoTable` / `CorePhotoViewer` React components (zoom / pan, thumbnail → full-res level of detail, side-by-side linked or unlinked holes) with `corePhotoViz` helpers, and Python `plot_core_photo_log`.  New "Core photo viewer" guide page.

---

## v0.1.12
**Demo viewer Vercel deployment**

- Demo viewer now deploys to Vercel via GitHub Apps; `vercel.json` configures the build command, output directory, and SPA rewrites
- Build script (`scripts/vercel-build.sh`) builds the baselode library from source before building the demo app, resolving the local `file:` dependency
- GSWA sample data copied from `test/data/gswa/` at build time so it is served by the deployed app without committing large CSV files to the demo app directory
- Added Data Attribution page listing the GSWA Geochemistry dataset source, CC BY 4.0 licence, and required credit lines

---

## v0.1.11
**Plotly template system**

- Added `BASELODE_TEMPLATE` (Light) and `BASELODE_DARK_TEMPLATE` named Plotly templates for both Python and JavaScript
- Light template consolidates all default chart styling (axis lines, grid, tick sizes, trace defaults for scatter/bar/box/heatmap/contour) into a single object
- Dark template (`#1b1b1f` background, warm grid, yellow accent) matches the docs site dark mode; available as `"baselode-dark"` in the Plotly template registry
- `template` parameter added to all strip-log helpers (`buildPlotConfig`, `buildCategoricalStripLogConfig`, `TracePlot`, `plot_drillhole_trace`, etc.)
- Updated documentation with theming and colour mapping guide sections

---

## v0.1.10
**Semantic colour mapping**

- Added built-in colour maps: `'commodity'` (18 elements — Au, Ag, Cu, …) and `'lithology'` (~30 rock types)
- Numeric strip-log traces auto-detect commodity elements in column names (e.g. `Au_ppm`, `cu_pct`) and apply the matching colour without configuration
- `colourMap` parameter added to categorical strip-log helpers in both JS and Python
- `getColour` / `get_colour` and `resolveColourMap` / `resolve_colour_map` exported for direct use

---

## v0.1.9
**CI fix**

- Fixed GitHub Actions release workflow: corrected tag detection in the publish pipeline (two follow-up patches)

---

## v0.1.8
**GitHub Actions CI/CD**

- Added automated release workflow: on tag push, runs tests, builds Python and JS packages, publishes to PyPI and npm
- Added separate test-build workflow for inspecting build artefacts without publishing

---

## v0.1.7
**Polygonal grade block viewer**

- New `grade_blocks` module (Python + JS) for loading and rendering closed polyhedral meshes (grade shells, geologic domains)
- JSON schema v1.0 for grade block datasets (vertices, triangles, attributes, material colour/opacity)
- 3D selection glow and edge-highlight on click; `addGradeBlocksToScene` integrates with the existing `Baselode3DScene`
- New Polygon Blocks demo page in the demo viewer

---

## v0.1.6
**Geology / lithology strip logs**

- Added geology interval loading (`load_geology` / `loadGeology`) and `buildCategoricalStripLogConfig` for rendering banded colour strip logs directly from interval rows
- Improved strip log rendering performance; faster demo app data loading

---

## v0.1.5
**3D selection glow + documentation site**

- Outline selection shader (`OutlinePass` via `EffectComposer`) applied to drillholes, structural discs, and block model blocks on click
- VitePress documentation site launched and deployed to Vercel
- 3D scene code refactored; screenshots added to docs

---

## v0.1.4
**Block model viewer**

- New `blockmodel` subpackage: CSV loading, column normalisation, validation, property stats, and block filtering (Python + JS)
- `BlockModelWidget` React component for interactive 3D voxel rendering with property-based colour mapping

---

## v0.1.3
**3D structural discs**

- Structural measurements rendered as oriented discs in the 3D scene
- `buildStructuralDiscs` + `setStructuralDiscs` pipeline: interpolates trace positions, converts dip/azimuth to disc normals, renders via Three.js

---

## v0.1.2
**Structural geology data support**

- Alpha/beta and dip/azimuth structural point measurements: data loading, column normalisation, tadpole strip-log rendering
- `load_structures` (Python), `parseStructuralPointsCSV` (JS), `buildTadpoleConfig` and `buildStructuralStripConfig` visualisation helpers
- Library clean-up and expanded column name normalisation

---

## v0.1.1
**Packaging fix**

- Fixed npm package configuration for local release

---

## v0.1.0
**Initial release**

- Python package: drillhole data loading (`load_collars`, `load_surveys`, `load_assays`), minimum curvature desurveying, Plotly 2D strip logs and collar map
- JavaScript/React library: CSV parsing, column normalisation, desurveying, Plotly strip logs (`buildPlotConfig`, `TracePlot`), Three.js 3D scene with orbit controls, drillhole cylinder rendering
- Demo viewer React app with GSWA sample data

- Add native Python/JS block-model forward preparation and Python gravity/magnetic
  execution with explicit density/J units, cell IDs/masks, strict indexed geometry,
  global budgets and correct post-superposition exact TMI. Unrotated full cells only.

- Add small bounded density inversion with supplied-error residual QC, explicit
  bounds/reference/scales/L2 edges, physical sensitivity operator, rank/condition
  and projected-gradient convergence gates, and reusable fitted forward requests.
  Native Python/JS contracts; optional Python SciPy numerical execution.

- Add bounded induced-only scalar SI susceptibility inversion with explicit fixed
  field/reference, J=chi*H0 conversion, observed/full-vector weak-response checks,
  physical sensitivities and separate linear/exact-TMI residual QC. Native Python/
  JS contracts reuse the pinned Python solver and existing explicit L2 controls.

- Add magnetic vector inversion for independently bounded Cartesian J, with explicit
  vector-component or weak linear-TMI objectives, componentwise L2 controls,
  amplitude/frame direction (undefined at zero), per-channel QC and exact-TMI
  diagnostics. Native Python/JS validation, physical operators, replay, nullity,
  sensitivity and convergence evidence reuse the pinned Python numerical backend.
