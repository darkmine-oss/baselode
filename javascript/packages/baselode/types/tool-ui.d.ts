import type { ComponentType, ReactNode } from 'react';
import type { ZodType } from 'zod';

export type BaselodeJsonObject = Record<string, unknown>;
export type BaselodeToolUiKind =
  | 'strip-log'
  | 'strip-log-grid'
  | '3d-scene'
  | 'geophysics-raster'
  | 'scatter-plot'
  | 'histogram-plot'
  | 'box-plot'
  | 'violin-plot'
  | 'ternary-plot'
  | 'map';

export interface BaselodePropertyMeta {
  label?: string;
  unit?: string | null;
  sourceAttribute?: string | null;
}

export type BaselodeStripLogChartType =
  | 'bar'
  | 'markers'
  | 'line'
  | 'markers+line'
  | 'categorical'
  | 'colored-line'
  | 'multi-line'
  | 'multi-stacked'
  | 'filled-line'
  | 'step-line'
  | 'heat-strip'
  | 'two-curve'
  | 'composition'
  | 'point-log';

export interface BaselodeStripLogTrack {
  id?: string;
  property: string;
  label?: string;
  displayType?: 'numeric' | 'categorical';
  chartType?: BaselodeStripLogChartType;
  colourMap?: string | Record<string, string>;
  colorBy?: string;
  logScale?: boolean;
  usePatterns?: boolean;
  stepped?: boolean;
  fillArea?: boolean;
  startFromZero?: boolean;
  multiProps?: string[];
  propertyOptions?: string[];
  allowPropertySelection?: boolean;
  allowChartTypeSelection?: boolean;
  showLegend?: boolean;
}

export interface BaselodeStripLogResult {
  id: string;
  /** Payload format version; omit it. A result without one is version 1. */
  version?: number;
  title?: string;
  hole: {
    id: string;
    points: BaselodeJsonObject[];
    metadata?: Record<string, string | number | boolean | null>;
  };
  tracks: BaselodeStripLogTrack[];
  height?: number;
  template?: 'baselode' | 'baselode-dark' | 'plotly-default';
  showModeBar?: boolean;
  propertyOptions?: string[];
  propertyMeta?: Record<string, BaselodePropertyMeta>;
  deriveMetaFromRows?: boolean;
  allowPropertySelection?: boolean;
  allowChartTypeSelection?: boolean;
  showLegend?: boolean;
  depthRange?: [number, number];
  defaultDepthRange?: [number, number];
}

/** Several holes side by side, with the same tracks and one depth axis. */
export interface BaselodeStripLogGridResult extends Omit<BaselodeStripLogResult, 'hole'> {
  holes: Array<{
    id: string;
    /** Column heading (default: the id). */
    label?: string;
    points: BaselodeJsonObject[];
    metadata?: Record<string, string | number | boolean | null>;
  }>;
}

export interface BaselodePropertyChangeEvent {
  trackId: string;
  property: string;
  displayType: 'numeric' | 'categorical';
  chartType: BaselodeStripLogChartType;
}

export interface BaselodeIntervalClickEvent {
  trackId: string;
  property: string;
  value: unknown;
  from: number;
  to: number;
  pointIndex?: number;
  /** The hole clicked, in a multi-hole strip log. */
  holeId?: string;
}

export interface BaselodeDepthRangeChangeEvent {
  trackId: string;
  depthRange: [number, number];
  /** The hole zoomed, in a multi-hole strip log; the window applies to every hole. */
  holeId?: string;
}

export interface BaselodeStripLogCallbacks {
  onPropertyChange?: (event: BaselodePropertyChangeEvent) => void;
  onTrackChange?: (track: BaselodeStripLogTrack) => void;
  onIntervalClick?: (event: BaselodeIntervalClickEvent) => void;
  onDepthRangeChange?: (event: BaselodeDepthRangeChangeEvent) => void;
}

export type BaselodeStripLogToolUiProps = BaselodeStripLogResult & BaselodeStripLogCallbacks;
export type BaselodeStripLogGridToolUiProps = BaselodeStripLogGridResult & BaselodeStripLogCallbacks;

export type BaselodeSceneHoleId = string | number;

export interface BaselodeSceneXyz {
  x: number;
  y: number;
  z: number;
  [key: string]: unknown;
}

export interface BaselodeSceneTracePoint extends BaselodeSceneXyz {
  md?: number | null;
}

export interface BaselodeSceneHole {
  id: BaselodeSceneHoleId;
  project?: string | null;
  points: BaselodeSceneTracePoint[];
  [key: string]: unknown;
}

export interface BaselodeSceneColourInterval {
  from: number;
  to: number;
  value?: string | number | boolean | null;
  [key: string]: unknown;
}

export interface BaselodeSceneDrillholeOptions {
  selectedAssayVariable?: string;
  assayIntervalsByHole?: Record<string, BaselodeSceneColourInterval[]>;
  isCategoricalVariable?: boolean;
  categoryColorMap?: Record<string, string>;
  categoryOrder?: string[];
  palette?: string[];
  scaleMode?: 'quantile' | 'linear' | 'log';
  continuous?: boolean;
  bins?: number;
  radius?: number;
  screenPixels?: number;
  labels?: boolean;
  collars?: boolean;
  dropLines?: boolean;
  [key: string]: unknown;
}

export interface BaselodeSceneStripLog {
  holeId: BaselodeSceneHoleId;
  depths: Array<number | null>;
  values: Array<number | null>;
  options?: {
    panelWidth?: number;
    lateralOffset?: number;
    color?: string;
    valueMin?: number;
    valueMax?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface BaselodeSceneStructure {
  hole_id: BaselodeSceneHoleId;
  depth?: number | null;
  mid?: number | null;
  dip?: number | null;
  azimuth?: number | null;
  alpha?: number | null;
  beta?: number | null;
  structure_type?: string | null;
  comments?: string | null;
  [key: string]: unknown;
}

export interface BaselodeSceneStructuralDiscOptions {
  radius?: number;
  discThickness?: number;
  opacity?: number;
  colorMap?: Record<string, string>;
  maxDiscs?: number;
  betaZeroAxis?: 'B' | 'R';
  betaHandedness?: 1 | -1;
  [key: string]: unknown;
}

export interface BaselodeSceneBlock {
  x: number;
  y: number;
  z: number;
  dx?: number;
  dy?: number;
  dz?: number;
  [key: string]: unknown;
}

export interface BaselodeSceneBlockStats {
  type?: 'numeric' | 'categorical';
  min?: number | null;
  max?: number | null;
  categories?: Array<string | number | boolean | null>;
  [key: string]: unknown;
}

export interface BaselodeSceneBlockOptions {
  opacity?: number;
  autoCenter?: boolean;
  offset?: { x?: number; y?: number; z?: number; [key: string]: unknown };
  [key: string]: unknown;
}

export type BaselodeSceneRasterBounds =
  | { minX: number; minY: number; maxX: number; maxY: number; [key: string]: unknown }
  | { x?: number; y?: number; width: number; height: number; [key: string]: unknown };

export interface BaselodeSceneViewState {
  camera: BaselodeSceneXyz;
  target: BaselodeSceneXyz;
  up?: BaselodeSceneXyz;
  [key: string]: unknown;
}

export interface Baselode3DSceneResult {
  id: string;
  /** Payload format version; omit it. A result without one is version 1. */
  version?: number;
  title?: string;
  subtitle?: string;
  height?: number;
  background?: 'white' | 'black';
  controlMode?: 'orbit' | 'fly';
  drillholes?: { holes: BaselodeSceneHole[]; options?: BaselodeSceneDrillholeOptions };
  stripLogs?: BaselodeSceneStripLog[];
  structuralDiscs?: {
    structures: BaselodeSceneStructure[];
    options?: BaselodeSceneStructuralDiscOptions;
    visible?: boolean;
  };
  blocks?: {
    data: BaselodeSceneBlock[];
    selectedProperty: string;
    stats?: BaselodeSceneBlockStats;
    options?: BaselodeSceneBlockOptions;
  };
  rasterOverlays?: Array<{
    id?: string;
    name?: string;
    source: { type: 'url'; url: string };
    bounds: BaselodeSceneRasterBounds;
    elevation?: number;
    opacity?: number;
    visible?: boolean;
    renderOrder?: number;
  }>;
  camera?: {
    viewState?: BaselodeSceneViewState;
    fitToBounds?: boolean;
    focusPadding?: number;
  };
}

export interface BaselodeGeophysicsRasterResult {
  id: string;
  /** Payload format version; omit it. A result without one is version 1. */
  version?: number;
  title?: string;
  subtitle?: string;
  raster: {
    data: Array<Array<Array<number | null>>>;
    transform?: [number, number, number, number, number, number] | null;
    crs?: string | number | null;
    nodata?: number | null;
    bandNames?: string[];
    metadata?: BaselodeJsonObject;
  };
  /** One-based band to display. */
  band?: number;
  /** Value units shown on the colour bar, e.g. 'nT'. */
  units?: string;
  palette?: BaselodeGeophysicsPalette;
  reversePalette?: boolean;
  stretch?: BaselodeGeophysicsStretch;
  /** Legacy absolute range; prefer `stretch: { mode: 'absolute', min, max }`. */
  clipRange?: [number, number];
  hillshade?: BaselodeGeophysicsHillshade;
  height?: number;
  showControls?: boolean;
}

export type BaselodeGeophysicsPalette =
  | 'viridis' | 'magma' | 'inferno' | 'plasma' | 'cividis' | 'turbo'
  | 'diverging' | 'rainbow' | 'magnetic' | 'terrain' | 'grayscale';

export type BaselodeGeophysicsStretch =
  | { mode: 'relative'; low?: number; high?: number }
  | { mode: 'absolute'; min: number; max: number }
  | { mode: 'equalize' };

export interface BaselodeGeophysicsHillshade {
  enabled?: boolean;
  /** Degrees clockwise from north. */
  azimuth?: number;
  /** Degrees above the horizon. */
  altitude?: number;
  /** 0 (flat colour) to 1 (full shading). */
  strength?: number;
  /** Vertical exaggeration, or 'auto' to scale the 95th-percentile gradient to 45°. */
  zFactor?: number | 'auto';
}

export interface BaselodeGeophysicsRasterCallbacks {
  onViewChange?: (view: {
    palette?: BaselodeGeophysicsPalette;
    reversePalette?: boolean;
    stretch?: BaselodeGeophysicsStretch;
    clipRange?: [number, number];
    hillshade?: BaselodeGeophysicsHillshade;
  }) => void;
}

export type BaselodeGeophysicsRasterToolUiProps =
  BaselodeGeophysicsRasterResult & BaselodeGeophysicsRasterCallbacks;

export interface BaselodeAnalyticsResultBase {
  id: string;
  /** Payload format version; omit it. A result without one is version 1. */
  version?: number;
  title?: string;
  rows: BaselodeJsonObject[];
  template?: 'baselode' | 'baselode-dark' | 'plotly-default';
  height?: number;
  showModeBar?: boolean;
}

export interface BaselodeScatterPlotResult extends BaselodeAnalyticsResultBase {
  xProp: string;
  yProp: string;
  colorBy?: string;
  colourMap?: string | Record<string, string>;
  markerColor?: string;
  markerSize?: number;
  markerOpacity?: number;
  log?: { x?: boolean; y?: boolean };
}

export interface BaselodeHistogramPlotResult extends BaselodeAnalyticsResultBase {
  prop: string;
  groupBy?: string;
  colourMap?: string | Record<string, string>;
  markerColor?: string;
  bins?: number;
  opacity?: number;
  log?: boolean;
}

export interface BaselodeBoxPlotResult extends BaselodeAnalyticsResultBase {
  prop: string;
  groupBy?: string;
  colourMap?: string | Record<string, string>;
  markerColor?: string;
  showOutliers?: boolean;
  log?: boolean;
}

export interface BaselodeViolinPlotResult extends BaselodeAnalyticsResultBase {
  prop: string;
  groupBy?: string;
  colourMap?: string | Record<string, string>;
  markerColor?: string;
  showBox?: boolean;
  showMeanLine?: boolean;
  log?: boolean;
}

export interface BaselodeTernaryPlotResult extends BaselodeAnalyticsResultBase {
  aProp: string;
  bProp: string;
  cProp: string;
  colorBy?: string;
  colourMap?: string | Record<string, string>;
  markerColor?: string;
  markerSize?: number;
  markerOpacity?: number;
}

/** A GeoJSON position: [x, y], longitude and latitude unless the result gives a crs. */
export type BaselodeMapPosition = [number, number] | [number, number, number];

export type BaselodeMapGeometry =
  | { type: 'Point'; coordinates: BaselodeMapPosition }
  | { type: 'MultiPoint'; coordinates: BaselodeMapPosition[] }
  | { type: 'LineString'; coordinates: BaselodeMapPosition[] }
  | { type: 'MultiLineString'; coordinates: BaselodeMapPosition[][] }
  | { type: 'Polygon'; coordinates: BaselodeMapPosition[][] }
  | { type: 'MultiPolygon'; coordinates: BaselodeMapPosition[][][] };

/** One GeoJSON feature: a geometry and the values to show, colour or size by. */
export interface BaselodeMapFeature {
  type: 'Feature';
  /** The feature's name or id, its default label. */
  id?: string | number;
  geometry: BaselodeMapGeometry;
  properties?: Record<string, string | number | boolean | null> | null;
}

export interface BaselodeMapFeatureCollection {
  type: 'FeatureCollection';
  features: BaselodeMapFeature[];
}

/**
 * The map under the features: 'satellite' (Esri World Imagery, the default)
 * or 'none' from a result; a host may also give a MapLibre style URL or
 * style object, through widgetProps or the component's props.
 */
export type BaselodeMapBasemap = 'satellite' | 'none' | string | Record<string, unknown>;

export interface BaselodeMapResult {
  id: string;
  version?: number;
  title?: string;
  subtitle?: string;
  /** Points, lines and polygons. */
  data: BaselodeMapFeatureCollection;
  /** Coordinate system of the positions: EPSG code or proj4 definition (default EPSG:4326). */
  crs?: string | number;
  /** Numbers use a colour ramp, text one colour per value. */
  colorBy?: string;
  colourMap?: string | Record<string, string>;
  /** CSS colour of features not coloured by a property. */
  color?: string;
  /** Numeric property to size points by. */
  sizeBy?: string;
  /** Property that names each feature (default: the feature id). */
  labelBy?: string;
  /** Names beside points (default: only for 30 points or fewer, none sharing a position). */
  labels?: boolean;
  basemap?: 'satellite' | 'none';
  /** Map height in pixels (default 360). */
  height?: number;
}

export interface BaselodeFeatureClickEvent {
  /** The feature's id, or its position in data.features when it has none. */
  id: string | number;
  /** The feature's name (labelBy, else its id), or null. */
  label: string | null;
  properties: Record<string, unknown>;
  geometryType: BaselodeMapGeometry['type'];
  /** Where the user clicked. */
  longitude: number | null;
  latitude: number | null;
}

export interface BaselodeMapCallbacks {
  onFeatureClick?: (event: BaselodeFeatureClickEvent) => void;
}

/** The component also takes an array of features as data. */
export type BaselodeMapToolUiProps = Omit<BaselodeMapResult, 'basemap' | 'data'>
  & BaselodeMapCallbacks
  & { basemap?: BaselodeMapBasemap; data: BaselodeMapFeatureCollection | BaselodeMapFeature[] };

/**
 * Give the map Tool UI the MapLibre module (maplibre-gl 5 or later) to draw
 * with, once, before a map is shown. Baselode never imports maplibre-gl
 * itself.
 */
export function setBaselodeMapLibre(maplibre: unknown): void;

/** Basemaps the map draws by name. */
export const BASELODE_MAP_BASEMAPS: Readonly<Record<'satellite', Readonly<Record<string, unknown>>>>;

export interface BaselodeToolUiResultMap {
  'strip-log': BaselodeStripLogResult;
  'strip-log-grid': BaselodeStripLogGridResult;
  '3d-scene': Baselode3DSceneResult;
  'geophysics-raster': BaselodeGeophysicsRasterResult;
  'scatter-plot': BaselodeScatterPlotResult;
  'histogram-plot': BaselodeHistogramPlotResult;
  'box-plot': BaselodeBoxPlotResult;
  'violin-plot': BaselodeViolinPlotResult;
  'ternary-plot': BaselodeTernaryPlotResult;
  map: BaselodeMapResult;
}

/** A drillhole clicked in the 3D scene. */
export interface BaselodeHoleClickEvent {
  holeId: BaselodeSceneHoleId;
  project: string | null;
  /** Measured depth at the clicked point, when known. */
  md: number | null;
  point: { x: number; y: number; z: number };
}

/** A structural disc clicked in the 3D scene. */
export interface BaselodeStructureClickEvent {
  hole_id: BaselodeSceneHoleId;
  depth?: number | null;
  structure_type?: string | null;
  dip?: number | null;
  azimuth?: number | null;
  comments?: string | null;
  [key: string]: unknown;
}

/** A block clicked in the 3D scene: the block row as drawn. */
export interface BaselodeBlockClickEvent {
  block: BaselodeSceneBlock;
}

export interface Baselode3DSceneCallbacks {
  onHoleClick?: (event: BaselodeHoleClickEvent) => void;
  onStructureClick?: (event: BaselodeStructureClickEvent) => void;
  onBlockClick?: (event: BaselodeBlockClickEvent) => void;
}

export type Baselode3DSceneToolUiProps = Baselode3DSceneResult & Baselode3DSceneCallbacks;

/** Rows clicked in a chart, by index into the result's `rows`. */
export interface BaselodePointClickEvent {
  rowIndexes: number[];
  rows: BaselodeJsonObject[];
  /** The clicked series (group) name. */
  trace: string | null;
}

/** Rows selected with the mode bar's box or lasso tool; empty when cleared. */
export interface BaselodeSelectionChangeEvent {
  rowIndexes: number[];
  rows: BaselodeJsonObject[];
}

export interface BaselodeChartCallbacks {
  onPointClick?: (event: BaselodePointClickEvent) => void;
  onSelectionChange?: (event: BaselodeSelectionChangeEvent) => void;
}

export type BaselodeScatterPlotToolUiProps = BaselodeScatterPlotResult & BaselodeChartCallbacks;
export type BaselodeHistogramPlotToolUiProps = BaselodeHistogramPlotResult & BaselodeChartCallbacks;
/** Box and violin plots report clicks only: Plotly selects their points only when every point is drawn. */
export type BaselodeBoxPlotToolUiProps = BaselodeBoxPlotResult & Pick<BaselodeChartCallbacks, 'onPointClick'>;
export type BaselodeViolinPlotToolUiProps = BaselodeViolinPlotResult & Pick<BaselodeChartCallbacks, 'onPointClick'>;
export type BaselodeTernaryPlotToolUiProps = BaselodeTernaryPlotResult & BaselodeChartCallbacks;

/** The callbacks each widget kind supports, as its registry record lists them. */
export interface BaselodeToolUiCallbacksMap {
  'strip-log': BaselodeStripLogCallbacks;
  'strip-log-grid': BaselodeStripLogCallbacks;
  '3d-scene': Baselode3DSceneCallbacks;
  'geophysics-raster': BaselodeGeophysicsRasterCallbacks;
  'scatter-plot': BaselodeChartCallbacks;
  'histogram-plot': BaselodeChartCallbacks;
  'box-plot': Pick<BaselodeChartCallbacks, 'onPointClick'>;
  'violin-plot': Pick<BaselodeChartCallbacks, 'onPointClick'>;
  'ternary-plot': BaselodeChartCallbacks;
  map: BaselodeMapCallbacks;
}

// The map's props take more basemaps and data shapes than its result does.
export interface BaselodeToolUiPropsMap extends Omit<BaselodeToolUiResultMap, 'map'> {
  'strip-log': BaselodeStripLogToolUiProps;
  'strip-log-grid': BaselodeStripLogGridToolUiProps;
  '3d-scene': Baselode3DSceneToolUiProps;
  'geophysics-raster': BaselodeGeophysicsRasterToolUiProps;
  'scatter-plot': BaselodeScatterPlotToolUiProps;
  'histogram-plot': BaselodeHistogramPlotToolUiProps;
  'box-plot': BaselodeBoxPlotToolUiProps;
  'violin-plot': BaselodeViolinPlotToolUiProps;
  'ternary-plot': BaselodeTernaryPlotToolUiProps;
  map: BaselodeMapToolUiProps;
}

/** The `onEvent` type each Tool UI callback is reported as. */
export const BASELODE_TOOL_UI_EVENT_TYPES: Readonly<{
  onPropertyChange: 'property-change';
  onTrackChange: 'track-change';
  onIntervalClick: 'interval-click';
  onDepthRangeChange: 'depth-range-change';
  onViewChange: 'view-change';
  onHoleClick: 'hole-click';
  onFeatureClick: 'feature-click';
  onStructureClick: 'structure-click';
  onBlockClick: 'block-click';
  onPointClick: 'point-click';
  onSelectionChange: 'selection-change';
}>;

export type BaselodeToolUiEventType =
  (typeof BASELODE_TOOL_UI_EVENT_TYPES)[keyof typeof BASELODE_TOOL_UI_EVENT_TYPES];

/**
 * A short sentence describing a Tool UI event, for a follow-up message to the
 * model, or null for an event it cannot describe.
 */
export function describeBaselodeToolUiEvent(
  event: { type: string; kind?: string; payload?: unknown } | null | undefined,
): string | null;

export interface BaselodeToolUiValidationIssue {
  readonly path: ReadonlyArray<PropertyKey>;
  readonly message: string;
  readonly code?: string;
}

export interface BaselodeToolUiValidationError {
  readonly issues: ReadonlyArray<BaselodeToolUiValidationIssue>;
  readonly message: string;
}

export type BaselodeToolUiParseResult<T> =
  | { readonly success: true; readonly data: T }
  | { readonly success: false; readonly error: BaselodeToolUiValidationError };

export interface BaselodeToolUiContract<K extends BaselodeToolUiKind = BaselodeToolUiKind> {
  readonly kind: K;
  readonly toolName: string;
  readonly schema: ZodType<BaselodeToolUiResultMap[K]>;
  readonly Component: ComponentType<BaselodeToolUiPropsMap[K]>;
  readonly callbacks: readonly string[];
  readonly styles: readonly string[];
  readonly peerDependencies: readonly string[];
}

export type BaselodeToolUiSchemaContract<K extends BaselodeToolUiKind = BaselodeToolUiKind> =
  Omit<BaselodeToolUiContract<K>, 'Component'>;

export const BASELODE_TOOL_UI_KINDS: Readonly<{
  STRIP_LOG: 'strip-log';
  STRIP_LOG_GRID: 'strip-log-grid';
  SCENE_3D: '3d-scene';
  GEOPHYSICS_RASTER: 'geophysics-raster';
  SCATTER_PLOT: 'scatter-plot';
  HISTOGRAM_PLOT: 'histogram-plot';
  BOX_PLOT: 'box-plot';
  VIOLIN_PLOT: 'violin-plot';
  TERNARY_PLOT: 'ternary-plot';
  MAP: 'map';
}>;

export const BASELODE_TOOL_UI_TOOL_NAMES: Readonly<Record<BaselodeToolUiKind, string>>;
export const BASELODE_TOOL_UI_CONTRACTS: {
  readonly [K in BaselodeToolUiKind]: BaselodeToolUiContract<K>;
};
export const BASELODE_TOOL_UI_SCHEMA_CONTRACTS: {
  readonly [K in BaselodeToolUiKind]: BaselodeToolUiSchemaContract<K>;
};

export const SerializableBaselodeStripLogTrackSchema: ZodType<BaselodeStripLogTrack>;
export const SerializableBaselodeStripLogSchema: ZodType<BaselodeStripLogResult>;
export const SerializableBaselodeStripLogGridSchema: ZodType<BaselodeStripLogGridResult>;
export const SerializableBaselode3DSceneSchema: ZodType<Baselode3DSceneResult>;
export const SerializableBaselodeGeophysicsRasterSchema: ZodType<BaselodeGeophysicsRasterResult>;
export const SerializableBaselodeScatterPlotSchema: ZodType<BaselodeScatterPlotResult>;
export const SerializableBaselodeHistogramPlotSchema: ZodType<BaselodeHistogramPlotResult>;
export const SerializableBaselodeBoxPlotSchema: ZodType<BaselodeBoxPlotResult>;
export const SerializableBaselodeViolinPlotSchema: ZodType<BaselodeViolinPlotResult>;
export const SerializableBaselodeTernaryPlotSchema: ZodType<BaselodeTernaryPlotResult>;
export const SerializableBaselodeMapSchema: ZodType<BaselodeMapResult>;

export function safeParseSerializableBaselodeStripLog(value: unknown): BaselodeStripLogResult | null;
export function safeParseSerializableBaselodeStripLogGrid(value: unknown): BaselodeStripLogGridResult | null;
export function safeParseSerializableBaselode3DScene(value: unknown): Baselode3DSceneResult | null;
export function safeParseSerializableBaselodeGeophysicsRaster(value: unknown): BaselodeGeophysicsRasterResult | null;
export function safeParseSerializableBaselodeScatterPlot(value: unknown): BaselodeScatterPlotResult | null;
export function safeParseSerializableBaselodeHistogramPlot(value: unknown): BaselodeHistogramPlotResult | null;
export function safeParseSerializableBaselodeBoxPlot(value: unknown): BaselodeBoxPlotResult | null;
export function safeParseSerializableBaselodeViolinPlot(value: unknown): BaselodeViolinPlotResult | null;
export function safeParseSerializableBaselodeTernaryPlot(value: unknown): BaselodeTernaryPlotResult | null;
export function safeParseSerializableBaselodeMap(value: unknown): BaselodeMapResult | null;

export function getBaselodeToolUiContract<K extends BaselodeToolUiKind>(kind: K): BaselodeToolUiContract<K>;
export function getBaselodeToolUiContract(kind: string): BaselodeToolUiContract | null;
export function getBaselodeToolUiContractByToolName(
  toolName: string,
  toolNames?: Partial<Record<BaselodeToolUiKind, string>>,
): BaselodeToolUiContract | null;
export function getBaselodeToolUiSchemaContract<K extends BaselodeToolUiKind>(
  kind: K,
): BaselodeToolUiSchemaContract<K>;
export function getBaselodeToolUiSchemaContract(kind: string): BaselodeToolUiSchemaContract | null;
export function getBaselodeToolUiSchemaContractByToolName(
  toolName: string,
  toolNames?: Partial<Record<BaselodeToolUiKind, string>>,
): BaselodeToolUiSchemaContract | null;
export function resolveBaselodeToolUiToolNames(
  toolNames?: Partial<Record<BaselodeToolUiKind, string>>,
): Readonly<Record<BaselodeToolUiKind, string>>;
export function parseBaselodeToolUiResult<K extends BaselodeToolUiKind>(
  kind: K,
  value: unknown,
): BaselodeToolUiParseResult<BaselodeToolUiResultMap[K]>;
export function isBaselodeToolUiResultEmpty<K extends BaselodeToolUiKind>(
  kind: K,
  value: BaselodeToolUiResultMap[K],
): boolean;

/** The JSON Schema of a Tool UI payload: always an object schema. */
export interface BaselodeJsonSchema {
  type: 'object';
  properties: Record<string, Record<string, unknown>>;
  required: string[];
  [keyword: string]: unknown;
}

export interface BaselodeToolDefinition<K extends BaselodeToolUiKind = BaselodeToolUiKind> {
  kind: K;
  name: string;
  description: string;
  inputSchema: BaselodeJsonSchema;
}

export interface BaselodeToolDefinitionOptions {
  toolNames?: Partial<Record<BaselodeToolUiKind, string>>;
  kinds?: readonly BaselodeToolUiKind[];
  descriptions?: Partial<Record<BaselodeToolUiKind, string>>;
}

export const BASELODE_TOOL_UI_DESCRIPTIONS: Readonly<Record<BaselodeToolUiKind, string>>;
export function getBaselodeToolUiJsonSchema(kind: BaselodeToolUiKind): BaselodeJsonSchema;
export function getBaselodeToolDefinitions(
  options?: BaselodeToolDefinitionOptions,
): BaselodeToolDefinition[];

/**
 * Recommended largest size of each widget's data, kept out of the model's
 * context budget: guidance, not checks.
 */
export interface BaselodeToolUiSizeLimits {
  'strip-log': { readonly points: number };
  'strip-log-grid': { readonly holes: number; readonly points: number };
  '3d-scene': {
    readonly holes: number;
    readonly tracePoints: number;
    readonly stripLogs: number;
    readonly structures: number;
    readonly blocks: number;
  };
  'geophysics-raster': { readonly cells: number };
  'scatter-plot': { readonly rows: number };
  'histogram-plot': { readonly rows: number };
  'box-plot': { readonly rows: number };
  'violin-plot': { readonly rows: number };
  'ternary-plot': { readonly rows: number };
  map: { readonly features: number; readonly vertices: number };
}

export interface BaselodeToolUiSampleOptions {
  /** Whole-number seed within ±(2^53 - 1); the same rows and seed give the same sample. */
  seed?: number;
}

export const BASELODE_TOOL_UI_SIZE_LIMITS: Readonly<BaselodeToolUiSizeLimits>;

/** The current Tool UI payload format version. */
export const BASELODE_TOOL_UI_RESULT_VERSION: number;
/**
 * Bring a saved tool result up to the current payload format. The parse
 * helpers call this before validating; a result without `version` is
 * version 1. Returns the same object when it is already current.
 */
export function upgradeBaselodeToolUiResult<T = unknown>(kind: BaselodeToolUiKind, value: T): T;
/** Ascending indexes of a seeded random sample of at most maxRows of count. */
export function sampleBaselodeToolUiIndexes(
  count: number,
  maxRows: number,
  options?: BaselodeToolUiSampleOptions,
): number[];
/** A seeded random sample of at most maxRows rows, in their original order. */
export function sampleBaselodeToolUiRows<T>(
  rows: readonly T[],
  maxRows: number,
  options?: BaselodeToolUiSampleOptions,
): T[];
/** Merge neighbouring strip-log rows so at most maxPoints remain. */
export function mergeBaselodeStripLogPoints(
  points: readonly BaselodeJsonObject[],
  maxPoints: number,
  options?: { categorical?: readonly string[] },
): BaselodeJsonObject[];

export const BaselodeStripLogToolUI: ComponentType<BaselodeStripLogToolUiProps>;
export const BaselodeStripLogGridToolUI: ComponentType<BaselodeStripLogGridToolUiProps>;
export const Baselode3DSceneToolUI: ComponentType<Baselode3DSceneToolUiProps>;
export const BaselodeGeophysicsRasterToolUI: ComponentType<BaselodeGeophysicsRasterToolUiProps>;
export const BaselodeScatterPlotToolUI: ComponentType<BaselodeScatterPlotToolUiProps>;
export const BaselodeHistogramPlotToolUI: ComponentType<BaselodeHistogramPlotToolUiProps>;
export const BaselodeBoxPlotToolUI: ComponentType<BaselodeBoxPlotToolUiProps>;
export const BaselodeViolinPlotToolUI: ComponentType<BaselodeViolinPlotToolUiProps>;
export const BaselodeTernaryPlotToolUI: ComponentType<BaselodeTernaryPlotToolUiProps>;
/** Loads MapLibre (an optional peer) on first render. */
export const BaselodeMapToolUI: ComponentType<BaselodeMapToolUiProps>;
export const PlotlyChart: ComponentType<{
  data: BaselodeJsonObject[];
  layout: BaselodeJsonObject;
  height?: number;
  showModeBar?: boolean;
  style?: Record<string, string | number>;
  /** Extra Plotly config, such as mode-bar buttons. Keep it stable across renders. */
  config?: Record<string, unknown>;
  /** Plotly event handlers; changing them never redraws the chart. */
  events?: {
    plotly_click?: (event: unknown) => void;
    plotly_selected?: (event: unknown) => void;
    plotly_deselect?: (event: unknown) => void;
  };
}>;

/** 'auto' follows the page (a dark/light class or `color-scheme`); 'light' or 'dark' sets it. */
export type BaselodeToolUiHostTheme = 'auto' | 'light' | 'dark';

/**
 * Sets light or dark for every Tool UI below it that has no `template` (or 3D
 * `background`) of its own. The nearest provider wins.
 */
export const BaselodeToolUiThemeProvider: ComponentType<{
  theme?: BaselodeToolUiHostTheme;
  children?: ReactNode;
}>;
