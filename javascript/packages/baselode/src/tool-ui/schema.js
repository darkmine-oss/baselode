/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { z } from 'zod';
import geophysicsScales from '../data/geophysics_color_scales.json';
import { BASELODE_TOOL_UI_SIZE_LIMITS, formatSizeLimit } from './sizeLimits.js';
import { BASELODE_TOOL_UI_RESULT_VERSION, upgradeBaselodeToolUiResult } from './versions.js';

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

// Results without a version are version 1; older results are upgraded
// before they reach the schema (see versions.js), so only a result from a
// newer Baselode fails here.
const VersionSchema = z.number().int().min(1)
  .max(BASELODE_TOOL_UI_RESULT_VERSION, {
    error: `This result uses a newer payload format than this Baselode supports (version ${BASELODE_TOOL_UI_RESULT_VERSION}); update baselode to show it.`,
  })
  .optional()
  .describe(`Payload format version. Omit it; a result without one is read as version 1. The current version is ${BASELODE_TOOL_UI_RESULT_VERSION}.`);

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
    .describe('Show a settings button on this track for its chart type and display options (colour, steps and fill, log scale, patterns, start at 0). On unless set to false.'),
  showLegend: z.boolean().optional().describe('Show the track legend.'),
}).describe('One column of the strip log.');

export const SerializableBaselodeStripLogSchema = z.object({
  id: z.string().min(1).describe(ID_DESCRIPTION),
  version: VersionSchema,
  title: z.string().optional().describe(TITLE_DESCRIPTION),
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
    .describe('Show a settings button on every track for its chart type and display options (colour, steps and fill, log scale, patterns, start at 0). On unless set to false.'),
  showLegend: z.boolean().optional().describe('Show track legends.'),
  depthRange: DepthRangeSchema.optional()
    .describe('Depth window set by the caller and reapplied whenever the result changes.'),
  defaultDepthRange: DepthRangeSchema.optional()
    .describe('Initial depth window; the user can zoom from it.'),
}).describe('Downhole strip log for one drillhole: data tracks side by side against depth.');

export function safeParseSerializableBaselodeStripLog(value) {
  const parsed = SerializableBaselodeStripLogSchema.safeParse(upgradeBaselodeToolUiResult('strip-log', value));
  return parsed.success ? parsed.data : null;
}

// --- Multi-hole strip log ---------------------------------------------------
// The single-hole strip log's options, with several holes in place of one.

const StripLogGridHoleSchema = z.object({
  id: z.string().min(1).describe('Hole id; unique within the result.'),
  label: z.string().optional().describe('Column heading for the hole (default: its id).'),
  points: z.array(JsonObjectSchema).describe(
    'Downhole rows for this hole, as for the single-hole strip log: depth columns '
    + '(from and to in metres, or a single depth) plus one column per property.',
  ),
  metadata: z.record(z.string(), PrimitiveJsonSchema).optional()
    .describe('Extra facts about the hole, such as project or collar coordinates.'),
}).describe('One hole and its downhole data.');

export const SerializableBaselodeStripLogGridSchema = SerializableBaselodeStripLogSchema
  .omit({ hole: true, tracks: true })
  .extend({
    holes: z.array(StripLogGridHoleSchema).min(1).describe(
      `Holes drawn side by side, left to right. Send at most ${LIMIT('strip-log-grid', 'holes')} holes `
      + `and ${LIMIT('strip-log-grid', 'points')} rows across all of them; merge neighbouring intervals first.`,
    ),
    tracks: z.array(SerializableBaselodeStripLogTrackSchema).min(1)
      .describe('Tracks drawn for every hole, left to right. A change the user makes to a track applies to every hole.'),
  })
  .superRefine((value, ctx) => {
    const seen = new Set();
    value.holes.forEach((hole, index) => {
      if (seen.has(hole.id)) {
        ctx.addIssue({ code: 'custom', path: ['holes', index, 'id'], message: `Hole id ${hole.id} is repeated; each hole needs its own id.` });
      }
      seen.add(hole.id);
    });
  })
  .describe('Strip logs for several drillholes side by side, with the same tracks and one depth axis: a correlation view.');

export function safeParseSerializableBaselodeStripLogGrid(value) {
  const parsed = SerializableBaselodeStripLogGridSchema.safeParse(upgradeBaselodeToolUiResult('strip-log-grid', value));
  return parsed.success ? parsed.data : null;
}

// --- 3D scene --------------------------------------------------------------
// Each layer is typed to what the scene code reads. Rows and option objects
// keep keys the schema does not name (point properties, structure comments),
// because the scene shows them when an object is clicked.

const HoleIdSchema = z.union([z.string().min(1), z.number()]);
const ColourSchema = z.string().min(1);
// Drillhole colour textures decode hex colours only.
const HexColourSchema = z.string().regex(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Use a hex colour such as #c0392b.');
const XyzSchema = z.looseObject({
  x: z.number().describe('Easting, in metres.'),
  y: z.number().describe('Northing, in metres.'),
  z: z.number().describe('Elevation, in metres (z up).'),
});

const TracePointSchema = z.looseObject({
  x: z.number().describe('Easting, in projected map metres.'),
  y: z.number().describe('Northing, in projected map metres.'),
  z: z.number().describe('Elevation in metres, z up.'),
  md: z.number().nullish().describe(
    'Measured depth along the hole in metres. When any point lacks it, depths are measured '
    + 'along the trace from the collar instead.',
  ),
}).describe('A point on the hole trace, collar first. Other keys are kept as point properties.');

const SceneHoleSchema = z.looseObject({
  id: HoleIdSchema.describe(
    'Hole id. Strip logs, structural discs and colour intervals find their hole by it.',
  ),
  project: z.string().nullish().describe('Project or tenement the hole belongs to.'),
  points: z.array(TracePointSchema).min(1)
    .describe('Desurveyed trace, collar first. A hole needs two distinct points to be drawn as a tube.'),
});

const ColourIntervalSchema = z.looseObject({
  from: z.number().describe('Top of the interval, metres along the hole.'),
  to: z.number().describe('Bottom of the interval, metres along the hole. Intervals with to <= from are not drawn.'),
  value: PrimitiveJsonSchema.optional().describe(
    'Value of the selected property: a number, or a code when isCategoricalVariable is true. '
    + 'Null or empty values are not drawn. Not needed with __HAS_ASSAY__.',
  ),
});

const DrillholeOptionsSchema = z.looseObject({
  selectedAssayVariable: z.string().optional().describe(
    'Property to colour the holes by. Needs assayIntervalsByHole. '
    + 'Use __HAS_ASSAY__ to colour only where any interval exists.',
  ),
  assayIntervalsByHole: z.record(z.string(), z.array(ColourIntervalSchema)).optional().describe(
    'Colour intervals per hole: { holeId: [{ from, to, value }] }. Keys match hole ids, ignoring '
    + 'case and surrounding spaces. Point properties alone do not colour holes.',
  ),
  isCategoricalVariable: z.boolean().optional()
    .describe('true for codes such as lithology: one colour per value instead of a colour ramp.'),
  categoryColorMap: z.record(z.string(), HexColourSchema).optional()
    .describe('Hex colour for each category value, e.g. #c0392b. Other categories get generated colours.'),
  categoryOrder: z.array(z.string()).optional().describe('Order of categories in the legend.'),
  palette: z.array(HexColourSchema).min(1).optional()
    .describe('Hex colours, low to high, for the numeric colour ramp.'),
  scaleMode: z.enum(['quantile', 'linear', 'log']).optional()
    .describe('How numeric values map to colours (default quantile). log needs positive values.'),
  continuous: z.boolean().optional().describe('Smooth colour ramp instead of colour classes.'),
  bins: z.number().int().min(2).max(64).optional().describe('Number of colour classes, 2 to 64 (default: palette length).'),
  radius: z.number().positive().optional()
    .describe('Tube radius in metres. Defaults to a size suited to the hole lengths.'),
  screenPixels: z.number().min(0).optional()
    .describe('Draw tubes with this radius in screen pixels at any zoom (0, the default, keeps the radius in metres).'),
  labels: z.boolean().optional().describe('Show hole id labels (default true).'),
  collars: z.boolean().optional().describe('Show collar markers (default true).'),
  dropLines: z.boolean().optional().describe('Draw a vertical line from each collar to one shared level (default false).'),
}).refine(
  (options) => !options.selectedAssayVariable || options.assayIntervalsByHole != null,
  { message: 'selectedAssayVariable needs assayIntervalsByHole.', path: ['assayIntervalsByHole'] },
);

const StripLogOptionsSchema = z.looseObject({
  panelWidth: z.number().positive().optional().describe('Width of the log panel, in metres.'),
  lateralOffset: z.number().optional().describe('Distance of the panel from the hole, in metres.'),
  color: ColourSchema.optional().describe('Line colour (CSS colour).'),
  valueMin: z.number().optional().describe('Value at the hole side of the panel (default: lowest value).'),
  valueMax: z.number().optional().describe('Value at the far side of the panel (default: highest value).'),
});

const SceneStripLogSchema = z.looseObject({
  holeId: HoleIdSchema.describe('Id of a hole in drillholes.holes to draw beside: equal to its id, with the same type.'),
  depths: z.array(z.number().nullable()).min(2)
    .describe('Measured depths in metres along the hole, one per value.'),
  values: z.array(z.number().nullable()).min(2)
    .describe('Numeric values, one per depth. Null values are skipped; at least two pairs must remain.'),
  options: StripLogOptionsSchema.optional().describe('Panel options.'),
}).superRefine((log, ctx) => {
  if (log.depths.length !== log.values.length) {
    ctx.addIssue({ code: 'custom', message: 'depths and values must have the same length.', path: ['values'] });
    return;
  }
  // The scene drops pairs with a missing depth or value and needs two left.
  const pairs = log.depths.filter((depth, i) => depth !== null && log.values[i] !== null).length;
  if (log.depths.length >= 2 && pairs < 2) {
    ctx.addIssue({ code: 'custom', message: 'A strip log needs at least two depths with values.', path: ['values'] });
  }
});

const StructureSchema = z.looseObject({
  hole_id: HoleIdSchema.describe('Id of the hole the measurement is on, ignoring case and surrounding spaces.'),
  depth: z.number().nullish().describe('Measured depth along the hole, in metres.'),
  mid: z.number().nullish().describe('Used as the depth when depth is missing.'),
  dip: z.number().nullish().describe('Dip in degrees from horizontal, 0 to 90.'),
  azimuth: z.number().nullish().describe('Dip direction in degrees clockwise from north, 0 to 360.'),
  alpha: z.number().nullish().describe('Core alpha angle in degrees; used instead of dip and azimuth when given.'),
  beta: z.number().nullish().describe('Core beta angle in degrees (default 0), used with alpha.'),
  structure_type: z.string().nullish()
    .describe('Kind of structure, e.g. joint, fault, bedding; sets the disc colour.'),
  comments: z.string().nullish().describe('Note shown when the disc is clicked.'),
}).describe('One measurement. Rows without a depth, or without dip and azimuth or alpha, are not drawn.');

const StructuralDiscOptionsSchema = z.looseObject({
  radius: z.number().positive().optional().describe('Disc radius in metres (default 5).'),
  discThickness: z.number().positive().optional().describe('Disc thickness in metres (default 0.2).'),
  opacity: z.number().min(0).max(1).optional().describe('Disc opacity from 0 to 1 (default 0.7).'),
  colorMap: z.record(z.string(), ColourSchema).optional().describe(
    'Colour per structure_type, keyed in lower case, e.g. { fault: "#e74c3c" }. '
    + 'Types not in the map are grey.',
  ),
  maxDiscs: z.number().int().positive().optional()
    .describe('Most discs to draw (default 3000); more are thinned evenly.'),
  betaZeroAxis: z.enum(['B', 'R']).optional().describe('Reference axis beta is measured from (default B).'),
  betaHandedness: z.union([z.literal(1), z.literal(-1)]).optional()
    .describe('1 (default) or -1 to measure beta the other way round.'),
});

const BlockSchema = z.looseObject({
  x: z.number().describe('Block centre easting, in metres.'),
  y: z.number().describe('Block centre northing, in metres.'),
  z: z.number().describe('Block centre elevation, in metres.'),
  dx: z.number().positive().optional().describe('Block size along x, in metres (default 1).'),
  dy: z.number().positive().optional().describe('Block size along y, in metres (default 1).'),
  dz: z.number().positive().optional().describe('Block size along z, in metres (default 1).'),
}).describe('One block. Other keys are its properties.');

const BlockStatsSchema = z.looseObject({
  type: z.enum(['numeric', 'categorical']).optional().describe('Kind of colour scale.'),
  min: z.number().nullish().describe('Lowest value of a numeric scale. Computed from data when missing.'),
  max: z.number().nullish().describe('Highest value of a numeric scale. Computed from data when missing.'),
  categories: z.array(PrimitiveJsonSchema).optional().describe('Categories of a categorical scale, in colour order.'),
});

const BlockOptionsSchema = z.looseObject({
  opacity: z.number().min(0).max(1).optional().describe('Block opacity from 0 to 1 (default 1).'),
  autoCenter: z.boolean().optional().describe(
    'Move the model to the origin (default true). Set false when blocks share map coordinates with drillholes.',
  ),
  offset: z.looseObject({
    x: z.number().optional().describe('Shift along x (default 0).'),
    y: z.number().optional().describe('Shift along y (default 0).'),
    z: z.number().optional().describe('Shift along z (default 0).'),
  }).optional().describe('Shift added to every block, in metres; replaces autoCenter.'),
});

const RasterBoundsSchema = z.union([
  z.looseObject({
    minX: z.number().describe('West edge.'),
    minY: z.number().describe('South edge.'),
    maxX: z.number().describe('East edge; greater than minX.'),
    maxY: z.number().describe('North edge; greater than minY.'),
  }).refine((b) => b.maxX > b.minX && b.maxY > b.minY, {
    message: 'Raster bounds must have maxX > minX and maxY > minY.',
  }),
  z.looseObject({
    x: z.number().optional().describe('West edge (default 0).'),
    y: z.number().optional().describe('South edge (default 0).'),
    width: z.number().positive().describe('Width, in scene units.'),
    height: z.number().positive().describe('Height, in scene units.'),
  }),
]).superRefine((bounds, ctx) => {
  // The scene reads { x, y, width, height } whenever width or height is
  // given, or x without maxX (normalizeBounds), so check that form then.
  if (!usesSizedBounds(bounds)) return;
  const positive = (value) => typeof value === 'number' && value > 0;
  const optionalNumber = (value) => value === undefined || typeof value === 'number';
  if (!positive(bounds.width) || !positive(bounds.height) || !optionalNumber(bounds.x) || !optionalNumber(bounds.y)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Raster bounds with width or height need a positive width and height (and numeric x and y when given).',
    });
  }
}).describe(
  'Map extent in scene coordinates: { minX, minY, maxX, maxY } or { x, y, width, height }. '
  + 'Bounds with width or height are read as the second form.',
);

function usesSizedBounds(bounds) {
  return 'width' in bounds || 'height' in bounds || ('x' in bounds && !('maxX' in bounds));
}

const ViewStateSchema = z.looseObject({
  camera: XyzSchema.describe('Camera position.'),
  target: XyzSchema.describe('Point the camera looks at.'),
  up: XyzSchema.optional().describe('Camera up direction (the scene keeps z up).'),
});

export const SerializableBaselode3DSceneSchema = z.object({
  id: z.string().min(1).describe(ID_DESCRIPTION),
  version: VersionSchema,
  title: z.string().optional().describe(TITLE_DESCRIPTION),
  subtitle: z.string().optional().describe(SUBTITLE_DESCRIPTION),
  height: z.number().positive().max(1400).optional().describe('Height in pixels (default 520).'),
  background: z.enum(['white', 'black']).optional().describe('Scene background colour. Omit it to follow the light or dark theme of the app showing the scene.'),
  controlMode: z.enum(['orbit', 'fly']).optional()
    .describe('orbit (default) turns around a pivot; fly moves the camera freely.'),
  drillholes: z.object({
    holes: z.array(SceneHoleSchema).describe(
      'Holes to draw, in projected map coordinates (metres), z up. md is the measured depth '
      + 'along the hole in metres; structural discs and strip logs are placed by it. '
      + `Send at most ${LIMIT('3d-scene', 'holes')} holes and ${LIMIT('3d-scene', 'tracePoints')} trace points in all.`,
    ),
    options: DrillholeOptionsSchema.optional().describe(
      'Drawing options. To colour holes by a property give selectedAssayVariable (the property) '
      + 'and assayIntervalsByHole; add isCategoricalVariable: true for codes such as lithology.',
    ),
  }).optional().describe('Drillhole traces.'),
  stripLogs: z.array(SceneStripLogSchema).optional()
    .describe(
      'Strip logs drawn beside holes, each a numeric log against depth. Needs drillholes. '
      + `Send at most ${LIMIT('3d-scene', 'stripLogs')} strip logs.`,
    ),
  structuralDiscs: z.object({
    structures: z.array(StructureSchema)
      .describe(
        'Structural measurements, placed on the drillholes by hole_id and depth. '
        + `Send at most ${LIMIT('3d-scene', 'structures')}.`,
      ),
    options: StructuralDiscOptionsSchema.optional().describe('Disc options.'),
    visible: z.boolean().optional().describe('Show the discs (default true).'),
  }).optional().describe('Structural discs placed on the drillholes. Needs drillholes.'),
  blocks: z.object({
    data: z.array(BlockSchema)
      .describe('Block rows: centres and sizes in metres, plus properties. '
        + `Send at most ${LIMIT('3d-scene', 'blocks')} blocks.`),
    selectedProperty: z.string().min(1).describe('Block property to colour by.'),
    stats: BlockStatsSchema.optional().describe(
      'Colour scale for the selected property: { type: numeric, min, max } or '
      + '{ type: categorical, categories } (categories in colour order). Computed from data '
      + 'when omitted. Missing values are drawn grey.',
    ),
    options: BlockOptionsSchema.optional().describe('Drawing options.'),
  }).optional().describe('Block model.'),
  rasterOverlays: z.array(z.object({
    id: z.string().optional().describe('Overlay id.'),
    name: z.string().optional().describe('Overlay name.'),
    source: z.object({
      type: z.literal('url').describe('Always url.'),
      url: z.string().min(1).describe('Image URL the browser can load.'),
    }).describe('Where the image comes from.'),
    bounds: RasterBoundsSchema,
    elevation: z.number().optional().describe('Height of the image plane (z).'),
    opacity: z.number().min(0).max(1).optional().describe('Opacity from 0 to 1.'),
    visible: z.boolean().optional().describe('Show the overlay (default true).'),
    renderOrder: z.number().optional().describe('Draw order among overlays.'),
  })).optional().describe('Map images, such as geophysics or geology, laid flat in the scene.'),
  camera: z.object({
    viewState: ViewStateSchema.optional()
      .describe('A camera view saved from the scene (getViewState) to restore; overrides framing.'),
    fitToBounds: z.boolean().optional().describe('Frame the drillholes or blocks (default true).'),
    focusPadding: z.number().positive().optional()
      .describe('Framing margin as a multiple of the content size (default 1.2).'),
  }).optional().describe('Initial camera.'),
}).superRefine((scene, ctx) => {
  // Strip logs find their hole by exact id, type included; one that matches
  // no hole is not drawn.
  const ids = new Set((scene.drillholes?.holes || []).map((hole) => hole.id));
  (scene.stripLogs || []).forEach((log, i) => {
    if (!ids.has(log.holeId)) {
      ctx.addIssue({
        code: 'custom',
        message: 'holeId matches no drillhole id (ids must be equal, with the same type).',
        path: ['stripLogs', i, 'holeId'],
      });
    }
  });
}).describe('Interactive 3D scene of drillholes, structural discs, block models and map overlays. Give at least one layer.');

export function safeParseSerializableBaselode3DScene(value) {
  const parsed = SerializableBaselode3DSceneSchema.safeParse(upgradeBaselodeToolUiResult('3d-scene', value));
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
  version: VersionSchema,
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
  const parsed = SerializableBaselodeGeophysicsRasterSchema.safeParse(upgradeBaselodeToolUiResult('geophysics-raster', value));
  return parsed.success ? parsed.data : null;
}

// --- Analytics plots (TRK-52) ------------------------------------------

const AnalyticsTemplateEnum = z.enum(['baselode', 'baselode-dark', 'plotly-default']);
const CategoricalColourMap = z.union([z.string(), z.record(z.string(), z.string())]);

const BaseAnalyticsSchema = z.object({
  id: z.string().min(1).describe(ID_DESCRIPTION),
  version: VersionSchema,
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
  const parsed = SerializableBaselodeScatterPlotSchema.safeParse(upgradeBaselodeToolUiResult('scatter-plot', value));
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
  const parsed = SerializableBaselodeHistogramPlotSchema.safeParse(upgradeBaselodeToolUiResult('histogram-plot', value));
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
  const parsed = SerializableBaselodeBoxPlotSchema.safeParse(upgradeBaselodeToolUiResult('box-plot', value));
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
  const parsed = SerializableBaselodeViolinPlotSchema.safeParse(upgradeBaselodeToolUiResult('violin-plot', value));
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
  const parsed = SerializableBaselodeTernaryPlotSchema.safeParse(upgradeBaselodeToolUiResult('ternary-plot', value));
  return parsed.success ? parsed.data : null;
}

// --- Map -------------------------------------------------------------------

const PositionSchema = z.array(z.number()).min(2).max(3)
  .describe('[x, y]: longitude and latitude, or easting and northing in the crs.');
const LineSchema = z.array(PositionSchema).min(2);
const RingSchema = z.array(PositionSchema).min(4)
  .refine(
    // Zod runs this even when the ring is too short or malformed.
    (ring) => ring.length < 4 || !Array.isArray(ring[0]) || !Array.isArray(ring.at(-1))
      || (ring[0].length === ring.at(-1).length && ring[0].every((value, at) => value === ring.at(-1)[at])),
    { message: 'A ring must close: its last position repeats the first.' },
  )
  .describe('A closed ring: its last position repeats the first.');

const GEOMETRY_TYPE = 'GeoJSON geometry type.';
const geometry = (type, coordinates, what) => z.object({
  type: z.literal(type).describe(GEOMETRY_TYPE),
  coordinates: coordinates.describe(what),
});

const GeometrySchema = z.union([
  geometry('Point', PositionSchema, 'The point\'s position.'),
  geometry('MultiPoint', z.array(PositionSchema).min(1), 'The points\' positions.'),
  geometry('LineString', LineSchema, 'The line\'s positions, in order.'),
  geometry('MultiLineString', z.array(LineSchema).min(1), 'Each line\'s positions, in order.'),
  geometry('Polygon', z.array(RingSchema).min(1), 'The outer ring, then any holes.'),
  geometry('MultiPolygon', z.array(z.array(RingSchema).min(1)).min(1), 'Each polygon\'s rings: the outer ring, then any holes.'),
]).describe('A GeoJSON geometry: a point (such as a drillhole collar), a line (such as a hole trace) or a polygon (such as a tenement).');

const FeatureSchema = z.looseObject({
  type: z.literal('Feature').describe('Always Feature.'),
  id: z.union([z.string(), z.number()]).optional().describe('The feature\'s name or id, shown as its label (such as a hole id).'),
  geometry: GeometrySchema.describe('Where the feature is.'),
  properties: z.record(z.string(), PrimitiveJsonSchema).nullable().optional()
    .describe('Values to show, colour or size by (depth, project, grade, ...).'),
}).describe('One GeoJSON feature.');

export const SerializableBaselodeMapSchema = z.object({
  id: z.string().min(1).describe(ID_DESCRIPTION),
  version: VersionSchema,
  title: z.string().optional().describe(TITLE_DESCRIPTION),
  subtitle: z.string().optional().describe(SUBTITLE_DESCRIPTION),
  data: z.looseObject({
    type: z.literal('FeatureCollection').describe('Always FeatureCollection.'),
    features: z.array(FeatureSchema).min(1).describe('The features to draw.'),
  }).describe(
    'A GeoJSON FeatureCollection of points, lines and polygons. '
    + `Send at most ${LIMIT('map', 'features')} features and ${LIMIT('map', 'vertices')} positions in all.`,
  ),
  crs: z.union([z.string().min(1), z.number().int().positive()]).optional().describe(
    'Coordinate system of the positions: an EPSG code such as EPSG:28350 (MGA zone 50) or a proj4 '
    + 'definition. Omit it for longitude and latitude (EPSG:4326).',
  ),
  colorBy: z.string().min(1).optional().describe(
    'Property to colour features by: numbers (such as a grade) use a colour ramp, text (such as '
    + 'hole type or project) one colour per value.',
  ),
  colourMap: CategoricalColourMap.optional().describe(`${COLOUR_MAP_DESCRIPTION} Colours colorBy as categories.`),
  color: z.string().min(1).optional().describe('CSS colour of features not coloured by a property.'),
  sizeBy: z.string().min(1).optional().describe('Numeric property to size points by, such as depth.'),
  labelBy: z.string().min(1).optional().describe('Property that names each feature, such as hole_id (default: the feature id).'),
  labels: z.boolean().optional().describe('Write names beside points (default: only for 30 points or fewer).'),
  basemap: z.enum(['satellite', 'none']).optional()
    .describe('Map under the features: satellite imagery (default) or none.'),
  height: z.number().positive().max(1200).optional().describe('Map height in pixels (default 360).'),
}).describe('Points, lines and polygons on a map, optionally coloured by a property, with points sized and labelled.');

export function safeParseSerializableBaselodeMap(value) {
  const parsed = SerializableBaselodeMapSchema.safeParse(upgradeBaselodeToolUiResult('map', value));
  return parsed.success ? parsed.data : null;
}
