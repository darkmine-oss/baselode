/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { z } from 'zod';
import geophysicsScales from '../data/geophysics_color_scales.json';
import { BASELODE_TOOL_UI_SIZE_LIMITS, formatSizeLimit } from './sizeLimits.js';

const LIMIT = (kind, part) => formatSizeLimit(BASELODE_TOOL_UI_SIZE_LIMITS[kind][part]);

const PrimitiveJsonSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const JsonObjectSchema = z.record(z.string(), z.unknown());
const DepthRangeSchema = z.tuple([z.number(), z.number()])
  .describe('Depth window [top, bottom] in metres along the hole.');

// Shared field descriptions (also used by the model tool definitions).
const ID_DESCRIPTION = 'Unique id for this visualisation, stable across re-renders of the same result.';
const TITLE_DESCRIPTION = 'Heading shown above the visualisation.';
const SUBTITLE_DESCRIPTION = 'Smaller text under the title.';
const TEMPLATE_DESCRIPTION = 'Chart style: baselode (light), baselode-dark, or plotly-default. Omit it to follow the light or dark theme of the app showing the chart.';
const COLOUR_MAP_DESCRIPTION = 'Category colours: the built-in map commodity or lithology, or an object mapping each category value to a CSS colour.';

const PropertyMetaSchema = z.object({
  label: z.string().optional().describe('Display name for the property.'),
  unit: z.string().nullish().describe('Unit of the values, e.g. ppm or %.'),
  sourceAttribute: z.string().nullish()
    .describe('Original attribute the values came from, shown when it differs from the label.'),
});

export const SerializableBaselodeStripLogTrackSchema = z.object({
  id: z.string().optional().describe('Optional id for the track, reported in track events.'),
  property: z.string().min(1).describe(
    'Column in hole.points to plot on this track. Depth, coordinate and id columns (from, to, '
    + 'depth, md, x, y, z, easting, northing, elevation, rl, hole_id, project and similar) cannot be '
    + 'plotted: copy them to another name first.',
  ),
  label: z.string().optional().describe('Track heading; defaults to the property name.'),
  displayType: z.enum(['numeric', 'categorical']).default('numeric')
    .describe('numeric for measured values (assays, logs); categorical for codes such as lithology.'),
  // Only the chart types the tool UI can render for its numeric/categorical
  // display types. 'annotations' and 'dip-azimuth' belong to the comment /
  // tadpole display types, which the serializable tool-UI config does not
  // support yet — accepting them here would silently coerce to a default.
  chartType: z.enum([
    'bar', 'markers', 'line', 'markers+line', 'categorical',
    'colored-line', 'multi-line', 'multi-stacked',
    'filled-line', 'step-line', 'heat-strip',
    'two-curve', 'composition', 'point-log',
  ]).optional().describe(
    'How to draw the track. Numeric: bar, markers, line, markers+line, heat-strip, or the '
    + 'multi-property multi-line, multi-stacked, two-curve and composition (use line with stepped '
    + 'or fillArea for steps or shading). Categorical: categorical (coloured bands) or point-log.',
  ),
  colourMap: z.union([z.string(), z.record(z.string(), z.string())]).optional()
    .describe(`${COLOUR_MAP_DESCRIPTION} Used by categorical bands and colorBy; not by point-log.`),
  // Colour a single numeric track by a separate categorical column (joined per
  // interval at its mid-depth). Ignored for multi-assay / categorical tracks.
  colorBy: z.string().min(1).optional()
    .describe('Categorical column used to colour a single numeric track (bar, markers, markers+line, or line without stepped or fillArea).'),
  // Log-scale the numeric value axis (bar / markers / markers+line / line /
  // filled-line / step-line chart types; ignored otherwise).
  logScale: z.boolean().optional()
    .describe('Log-scale the value axis (bar, markers, line, markers+line and two-curve tracks only).'),
  // Hatch categorical bands with the built-in lithology pattern map.
  usePatterns: z.boolean().optional()
    .describe('Hatch categorical bands with the built-in lithology patterns.'),
  // Line-geometry variants (line chart type only): stepped honours interval
  // extents; fillArea shades back to zero.
  stepped: z.boolean().optional().describe('Line tracks: draw steps that follow each interval.'),
  fillArea: z.boolean().optional().describe('Line tracks: shade the area back to zero.'),
  // Pin the depth axis shallow end to 0 so tracks of one hole align even
  // when sampling starts down-hole.
  startFromZero: z.boolean().optional()
    .describe('Start a numeric track\'s depth axis at 0 m. To line up point-log tracks too, set defaultDepthRange instead.'),
  // Assays plotted together in a `multi-line` / `multi-stacked` / `two-curve`
  // / `composition` track. When omitted the component seeds from the track
  // property + other numeric columns.
  multiProps: z.array(z.string().min(1)).optional()
    .describe('Columns drawn together by multi-line, multi-stacked, two-curve and composition tracks.'),
  propertyOptions: z.array(z.string().min(1)).optional()
    .describe('Columns the user may switch this track to. Include the track\'s own property: if it is missing, the track starts on the first option. Only columns with data count; leave out tracks for empty columns.'),
  allowPropertySelection: z.boolean().optional()
    .describe('Show a property picker on this track.'),
  allowChartTypeSelection: z.boolean().optional()
    .describe('Show a chart-type picker on this track.'),
  showLegend: z.boolean().optional().describe('Show the track legend.'),
}).describe('One column of the strip log.');

export const SerializableBaselodeStripLogSchema = z.object({
  id: z.string().min(1).describe(ID_DESCRIPTION),
  title: z.string().optional().describe(TITLE_DESCRIPTION),
  subtitle: z.string().optional().describe(SUBTITLE_DESCRIPTION),
  hole: z.object({
    id: z.string().min(1).describe('Hole id.'),
    points: z.array(JsonObjectSchema).describe(
      'Downhole rows, one per interval or sample: depth columns (from and to in metres, '
      + 'or a single depth) plus one column per property. Categorical bands need from and to; '
      + 'for depth-only categorical samples use the point-log chart type. '
      + `Send at most ${LIMIT('strip-log', 'points')} rows; merge neighbouring intervals on longer holes first.`,
    ),
    metadata: z.record(z.string(), PrimitiveJsonSchema).optional()
      .describe('Extra facts about the hole, such as project or collar coordinates.'),
  }).describe('The hole and its downhole data.'),
  tracks: z.array(SerializableBaselodeStripLogTrackSchema).min(1)
    .describe('Tracks drawn side by side, left to right.'),
  height: z.number().positive().max(1200).optional().describe('Height in pixels (default 420).'),
  template: z.enum(['baselode', 'baselode-dark', 'plotly-default']).optional()
    .describe(TEMPLATE_DESCRIPTION),
  showModeBar: z.boolean().optional().describe('Show the Plotly toolbar.'),
  propertyOptions: z.array(z.string().min(1)).optional()
    .describe('Columns the user may pick from on any track; defaults to every column with data. Include every track\'s property: a track whose property is missing or has no data starts on the first option. Leave out tracks for empty columns.'),
  propertyMeta: z.record(z.string(), PropertyMetaSchema).optional()
    .describe('Labels and units per property, keyed by column name.'),
  deriveMetaFromRows: z.boolean().optional()
    .describe('Fill missing units from the rows\' analysis_uom and analyte_attribute columns.'),
  allowPropertySelection: z.boolean().optional()
    .describe('Show property pickers on every track.'),
  allowChartTypeSelection: z.boolean().optional()
    .describe('Show chart-type pickers on every track.'),
  showLegend: z.boolean().optional().describe('Show track legends.'),
  depthRange: DepthRangeSchema.optional()
    .describe('Depth window set by the caller and reapplied whenever the result changes.'),
  defaultDepthRange: DepthRangeSchema.optional()
    .describe('Initial depth window; the user can zoom from it.'),
}).describe('Downhole strip log for one drillhole: data tracks side by side against depth.');

export function safeParseSerializableBaselodeStripLog(value) {
  const parsed = SerializableBaselodeStripLogSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const SerializableBaselode3DSceneSchema = z.object({
  id: z.string().min(1).describe(ID_DESCRIPTION),
  title: z.string().optional().describe(TITLE_DESCRIPTION),
  subtitle: z.string().optional().describe(SUBTITLE_DESCRIPTION),
  height: z.number().positive().max(1400).optional().describe('Height in pixels (default 520).'),
  background: z.enum(['white', 'black']).optional().describe('Scene background colour. Omit it to follow the light or dark theme of the app showing the scene.'),
  controlMode: z.enum(['orbit', 'fly']).optional()
    .describe('orbit (default) turns around a pivot; fly moves the camera freely.'),
  drillholes: z.object({
    holes: z.array(JsonObjectSchema).describe(
      'Holes to draw: each { id, project?, points: [{ x, y, z, md, ...properties }] } '
      + 'in projected map coordinates (metres), z up. md is the measured depth along the hole '
      + 'in metres; structural discs and strip logs are placed by it. '
      + `Send at most ${LIMIT('3d-scene', 'holes')} holes and ${LIMIT('3d-scene', 'tracePoints')} trace points in all.`,
    ),
    options: JsonObjectSchema.optional().describe(
      'Drawing options. To colour holes by a property give selectedAssayVariable (the property) '
      + 'and assayIntervalsByHole: { holeId: [{ from, to, value }] } with depths in metres; '
      + 'add isCategoricalVariable: true for codes such as lithology. Point properties alone '
      + 'do not colour holes.',
    ),
  }).optional().describe('Drillhole traces.'),
  stripLogs: z.array(JsonObjectSchema).optional()
    .describe(
      'Strip logs drawn beside holes: each { holeId, depths, values, options? } where holeId matches '
      + 'a drillhole id and depths (metres along the hole) and values are parallel numeric arrays '
      + 'of at least two pairs. options: panelWidth, lateralOffset, color, valueMin, valueMax. '
      + `Send at most ${LIMIT('3d-scene', 'stripLogs')} strip logs.`,
    ),
  structuralDiscs: z.object({
    structures: z.array(JsonObjectSchema)
      .describe(
        'Structural measurements: each { hole_id, depth, dip, azimuth, structure_type?, ... }, '
        + 'with depth in metres along the hole. '
        + `Send at most ${LIMIT('3d-scene', 'structures')}.`,
      ),
    options: JsonObjectSchema.optional().describe('Disc options, e.g. radius, opacity, colorMap.'),
    visible: z.boolean().optional().describe('Show the discs (default true).'),
  }).optional().describe('Structural discs placed on the drillholes. Needs drillholes.'),
  blocks: z.object({
    data: z.array(JsonObjectSchema)
      .describe('Block rows: each { x, y, z, dx, dy, dz, ...properties }, centres and sizes in metres. '
        + `Send at most ${LIMIT('3d-scene', 'blocks')} blocks.`),
    selectedProperty: z.string().min(1).describe('Block property to colour by.'),
    stats: JsonObjectSchema.optional().describe(
      'Colour scale for the selected property: { type: numeric, min, max } or '
      + '{ type: categorical, categories } (categories in colour order). Computed from data '
      + 'when omitted. Missing values are drawn grey.',
    ),
    options: JsonObjectSchema.optional().describe(
      'Drawing options: opacity, and autoCenter (default true, which moves the model to the '
      + 'origin; set false when blocks share map coordinates with drillholes).',
    ),
  }).optional().describe('Block model.'),
  rasterOverlays: z.array(z.object({
    id: z.string().optional().describe('Overlay id.'),
    name: z.string().optional().describe('Overlay name.'),
    source: z.object({
      type: z.literal('url').describe('Always url.'),
      url: z.string().min(1).describe('Image URL the browser can load.'),
    }).describe('Where the image comes from.'),
    bounds: JsonObjectSchema
      .describe('Map extent: { minX, minY, maxX, maxY } or { x, y, width, height }, in scene coordinates.'),
    elevation: z.number().optional().describe('Height of the image plane (z).'),
    opacity: z.number().optional().describe('Opacity from 0 to 1.'),
    visible: z.boolean().optional().describe('Show the overlay (default true).'),
    renderOrder: z.number().optional().describe('Draw order among overlays.'),
  })).optional().describe('Map images, such as geophysics or geology, laid flat in the scene.'),
  camera: z.object({
    viewState: JsonObjectSchema.optional()
      .describe('A camera view saved from the scene (getViewState) to restore; overrides framing.'),
    fitToBounds: z.boolean().optional().describe('Frame the drillholes or blocks (default true).'),
    focusPadding: z.number().positive().optional()
      .describe('Framing margin as a multiple of the content size (default 1.2).'),
  }).optional().describe('Initial camera.'),
}).describe('Interactive 3D scene of drillholes, structural discs, block models and map overlays. Give at least one layer.');

export function safeParseSerializableBaselode3DScene(value) {
  const parsed = SerializableBaselode3DSceneSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// --- Geophysics raster ---------------------------------------------------

const RasterCellSchema = z.number().nullable();
const RasterGridSchema = z.array(z.array(RasterCellSchema).min(1)).min(1);
const RasterTransformSchema = z.tuple([
  z.number(), z.number(), z.number(), z.number(), z.number(), z.number(),
]);

const GeophysicsStretchSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('relative').describe('Stretch between two percentiles of the data.'),
    low: z.number().min(0).max(100).optional().describe('Lower percentile (default 2).'),
    high: z.number().min(0).max(100).optional().describe('Upper percentile (default 98).'),
  }),
  z.object({
    mode: z.literal('absolute').describe('Stretch between two data values.'),
    min: z.number().describe('Value at the bottom of the palette.'),
    max: z.number().describe('Value at the top of the palette.'),
  }),
  z.object({ mode: z.literal('equalize').describe('Histogram-equalised colours.') }),
]).refine(
  // Same rule as normalizeGeophysicsStretch, including the 2/98 defaults.
  (stretch) => (stretch.mode === 'relative' ? (stretch.low ?? 2) < (stretch.high ?? 98)
    : stretch.mode === 'absolute' ? stretch.min < stretch.max : true),
  { message: 'Stretch limits must increase (low < high, min < max).' },
);

export const SerializableBaselodeGeophysicsRasterSchema = z.object({
  id: z.string().min(1).describe(ID_DESCRIPTION),
  title: z.string().optional().describe(TITLE_DESCRIPTION),
  subtitle: z.string().optional().describe(SUBTITLE_DESCRIPTION),
  raster: z.object({
    data: z.array(RasterGridSchema).min(1).refine(
      // Every band must share one rectangular shape, as the renderer requires.
      (bands) => bands.every((band) => band.length === bands[0].length
        && band.every((row) => row.length === bands[0][0].length)),
      { message: 'Raster bands must share one rectangular row/column shape.' },
    ).describe('Bands, each a grid of rows of cell values (null for no data); all bands the same shape. '
      + `Send at most ${LIMIT('geophysics-raster', 'cells')} cells per band (for example 200 by 200); `
      + 'thin larger grids first.'),
    transform: RasterTransformSchema.nullable().optional()
      .describe('Affine geotransform [a, b, c, d, e, f] from pixel to map coordinates.'),
    crs: z.union([z.string(), z.number()]).nullable().optional()
      .describe('Coordinate reference system, e.g. EPSG:28350 or 28350.'),
    nodata: z.number().nullable().optional().describe('Cell value meaning no data.'),
    bandNames: z.array(z.string()).optional().describe('Name of each band.'),
    metadata: JsonObjectSchema.optional().describe('Extra facts about the raster.'),
  }).describe('The gridded data.'),
  band: z.number().int().min(1).optional().describe('Band to show, counting from 1.'),
  units: z.string().optional().describe('Units of the values, e.g. nT.'),
  palette: z.enum(Object.keys(geophysicsScales.scales)).optional().describe('Colour palette.'),
  reversePalette: z.boolean().optional().describe('Reverse the palette.'),
  stretch: GeophysicsStretchSchema.optional().describe(
    'Colour stretch: relative (percentiles low/high, default 2/98), absolute (min/max values) or equalize.',
  ),
  clipRange: z.tuple([z.number(), z.number()]).optional()
    .describe('Older form of an absolute stretch, used when stretch is not given: values outside [min, max] take the end colours.'),
  hillshade: z.object({
    enabled: z.boolean().optional().describe('Turn shading on.'),
    azimuth: z.number().min(0).max(360).optional().describe('Light direction in degrees from north.'),
    altitude: z.number().gt(0).max(90).optional().describe('Light height in degrees above the horizon.'),
    strength: z.number().min(0).max(1).optional().describe('How strongly shading darkens colours.'),
    zFactor: z.union([z.number().positive(), z.literal('auto')]).optional()
      .describe('Vertical exaggeration, or auto.'),
  }).optional().describe('Sun shading that brings out texture.'),
  height: z.number().positive().max(1200).optional().describe('Height in pixels (default 360).'),
  showControls: z.boolean().optional().describe('Show palette, stretch and shading controls.'),
}).describe('Gridded geophysics image (magnetics, gravity, radiometrics and similar) with a colour scale.');

export function safeParseSerializableBaselodeGeophysicsRaster(value) {
  const parsed = SerializableBaselodeGeophysicsRasterSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// --- Analytics plots (TRK-52) ------------------------------------------

const AnalyticsTemplateEnum = z.enum(['baselode', 'baselode-dark', 'plotly-default']);
const CategoricalColourMap = z.union([z.string(), z.record(z.string(), z.string())]);

const BaseAnalyticsSchema = z.object({
  id: z.string().min(1).describe(ID_DESCRIPTION),
  title: z.string().optional().describe(TITLE_DESCRIPTION),
  rows: z.array(JsonObjectSchema).describe(
    'Data rows, one object per sample, keyed by column name. '
    + `Send at most ${LIMIT('scatter-plot', 'rows')} rows; sample larger tables first.`,
  ),
  template: AnalyticsTemplateEnum.optional().describe(TEMPLATE_DESCRIPTION),
  height: z.number().positive().max(1200).optional().describe('Height in pixels.'),
  showModeBar: z.boolean().optional().describe('Show the Plotly toolbar.'),
});

const GROUP_BY_DESCRIPTION = 'Categorical column to split the data into groups.';
const MARKER_COLOR_DESCRIPTION = 'Single CSS colour used when not colouring by a column.';
const LOG_DESCRIPTION = 'Log-scale the value axis.';

export const SerializableBaselodeScatterPlotSchema = BaseAnalyticsSchema.extend({
  xProp: z.string().min(1).describe('Column for the x axis.'),
  yProp: z.string().min(1).describe('Column for the y axis.'),
  colorBy: z.string().min(1).optional()
    .describe('Categorical column to colour points by, one colour per value (up to about 10 values); not for continuous grades.'),
  colourMap: CategoricalColourMap.optional().describe(COLOUR_MAP_DESCRIPTION),
  markerColor: z.string().optional().describe(MARKER_COLOR_DESCRIPTION),
  markerSize: z.number().positive().optional().describe('Point size in pixels.'),
  markerOpacity: z.number().min(0).max(1).optional().describe('Point opacity from 0 to 1.'),
  log: z.object({
    x: z.boolean().optional().describe('Log-scale the x axis.'),
    y: z.boolean().optional().describe('Log-scale the y axis.'),
  }).optional().describe('Log axes.'),
}).describe('Scatter plot of two numeric columns, optionally coloured by a categorical column.');

export function safeParseSerializableBaselodeScatterPlot(value) {
  const parsed = SerializableBaselodeScatterPlotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const SerializableBaselodeHistogramPlotSchema = BaseAnalyticsSchema.extend({
  prop: z.string().min(1).describe('Numeric column to plot.'),
  groupBy: z.string().min(1).optional().describe(GROUP_BY_DESCRIPTION),
  colourMap: CategoricalColourMap.optional().describe(COLOUR_MAP_DESCRIPTION),
  markerColor: z.string().optional().describe(MARKER_COLOR_DESCRIPTION),
  bins: z.number().int().positive().optional().describe('Number of bins.'),
  opacity: z.number().min(0).max(1).optional().describe('Bar opacity from 0 to 1.'),
  log: z.boolean().optional().describe('Log-scale the count axis.'),
}).describe('Histogram of one numeric column, optionally overlaid by group.');

export function safeParseSerializableBaselodeHistogramPlot(value) {
  const parsed = SerializableBaselodeHistogramPlotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const SerializableBaselodeBoxPlotSchema = BaseAnalyticsSchema.extend({
  prop: z.string().min(1).describe('Numeric column to plot.'),
  groupBy: z.string().min(1).optional().describe(GROUP_BY_DESCRIPTION),
  colourMap: CategoricalColourMap.optional().describe(COLOUR_MAP_DESCRIPTION),
  markerColor: z.string().optional().describe(MARKER_COLOR_DESCRIPTION),
  showOutliers: z.boolean().optional().describe('Draw outlier points.'),
  log: z.boolean().optional().describe(LOG_DESCRIPTION),
}).describe('Box-and-whisker plot of one numeric column, optionally one box per group.');

export function safeParseSerializableBaselodeBoxPlot(value) {
  const parsed = SerializableBaselodeBoxPlotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const SerializableBaselodeViolinPlotSchema = BaseAnalyticsSchema.extend({
  prop: z.string().min(1).describe('Numeric column to plot.'),
  groupBy: z.string().min(1).optional().describe(GROUP_BY_DESCRIPTION),
  colourMap: CategoricalColourMap.optional().describe(COLOUR_MAP_DESCRIPTION),
  markerColor: z.string().optional().describe(MARKER_COLOR_DESCRIPTION),
  showBox: z.boolean().optional().describe('Draw a box plot inside each violin.'),
  showMeanLine: z.boolean().optional().describe('Draw the mean line.'),
  log: z.boolean().optional().describe(LOG_DESCRIPTION),
}).describe('Violin plot showing the distribution of one numeric column, optionally per group.');

export function safeParseSerializableBaselodeViolinPlot(value) {
  const parsed = SerializableBaselodeViolinPlotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const SerializableBaselodeTernaryPlotSchema = BaseAnalyticsSchema.extend({
  aProp: z.string().min(1).describe('Column for the first corner.'),
  bProp: z.string().min(1).describe('Column for the second corner.'),
  cProp: z.string().min(1).describe('Column for the third corner.'),
  colorBy: z.string().min(1).optional()
    .describe('Categorical column to colour points by, one colour per value (up to about 10 values); not for continuous grades.'),
  colourMap: CategoricalColourMap.optional().describe(COLOUR_MAP_DESCRIPTION),
  markerColor: z.string().optional().describe(MARKER_COLOR_DESCRIPTION),
  markerSize: z.number().positive().optional().describe('Point size in pixels.'),
  markerOpacity: z.number().min(0).max(1).optional().describe('Point opacity from 0 to 1.'),
}).describe('Ternary plot of three columns as proportions of their sum.');

export function safeParseSerializableBaselodeTernaryPlot(value) {
  const parsed = SerializableBaselodeTernaryPlotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
