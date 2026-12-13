/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Column display type classification for strip log visualization.
 *
 * Every loaded column is assigned a display type that drives:
 * - which columns appear in strip log property dropdowns
 * - which chart type options are offered for a given column
 */

/** Numeric measurement column — rendered as bar, marker, or line */
export const DISPLAY_NUMERIC = 'numeric';

/** Categorical string column — rendered as coloured interval bands */
export const DISPLAY_CATEGORICAL = 'categorical';

/** Free-text comment column — rendered as labelled interval boxes */
export const DISPLAY_COMMENT = 'comment';

/** Hidden column — not shown in strip log dropdowns */
export const DISPLAY_HIDDEN = 'hidden';

/** Tadpole log — dip head + azimuth tail, shows both dip and azimuth */
export const DISPLAY_TADPOLE = 'tadpole';

/**
 * Available chart type options for each display type.
 * Used to populate the chart-type dropdown in TracePlot.
 */
export const CHART_OPTIONS = {
  // The dropdown lists geometries only. Variations collapse into options:
  // graded colouring is a Colour choice (GRADED_COLOR_BY), stepped and
  // area-fill are Line toggles. The legacy 'colored-line' / 'filled-line' /
  // 'step-line' chart-type strings still render (buildPlotConfig normalises
  // them) but are no longer offered.
  [DISPLAY_NUMERIC]: [
    { value: 'bar', label: 'Bars' },
    { value: 'markers', label: 'Markers' },
    { value: 'markers+line', label: 'Markers + Line' },
    { value: 'line', label: 'Line only' },
    { value: 'multi-line', label: 'Multiple: lines' },
    { value: 'multi-stacked', label: 'Multiple: stacked bars' },
    { value: 'heat-strip', label: 'Heat strip' },
    { value: 'two-curve', label: 'Two-curve fill' },
    { value: 'composition', label: 'Composition' },
  ],
  [DISPLAY_CATEGORICAL]: [
    { value: 'categorical', label: 'Categorical bands' },
    { value: 'point-log', label: 'Point log' },
  ],
  [DISPLAY_COMMENT]: [
    { value: 'comment', label: 'Comments' },
    { value: 'annotations', label: 'Annotations' },
  ],
  [DISPLAY_TADPOLE]: [
    { value: 'tadpole', label: 'Tadpole' },
    { value: 'dip-azimuth', label: 'Dip / azimuth' },
  ],
  [DISPLAY_HIDDEN]: [],
};

/**
 * Numeric chart types that plot several properties in one track. These use
 * the multi-property selection machinery (`multiProps` / `series`) instead of
 * the single property picker: `two-curve` consumes the first two selections
 * and `composition` stacks every selection.
 */
export const MULTI_PROPERTY_CHART_TYPES = ['multi-line', 'multi-stacked', 'two-curve', 'composition'];

/**
 * Numeric chart types whose value axis supports a log scale — the UI offers
 * the toggle for these and buildPlotConfig honours `logScale` on them.
 * (The legacy filled-line / step-line strings stay for saved configs.)
 */
export const LOG_SCALE_CHART_TYPES = new Set([
  'bar', 'markers', 'markers+line', 'line', 'filled-line', 'step-line', 'two-curve',
]);

/**
 * Sentinel `colorBy` value selecting the graded (value-coloured) rendering —
 * "colour by the value itself" rather than by a categorical column. Mirrored
 * by the Python GRADED_COLOR_BY in drill/columns.py.
 */
export const GRADED_COLOR_BY = '__graded__';

/**
 * Whether a chart type plots several properties in one track.
 *
 * @param {string} chartType
 * @returns {boolean}
 */
export function isMultiPropertyChartType(chartType) {
  return MULTI_PROPERTY_CHART_TYPES.includes(chartType);
}

/**
 * Column names (lowercased) that are always hidden from strip log views.
 * Covers hole IDs, project codes, coordinates, depth/interval fields, and geometry.
 */
export const HIDDEN_COLUMNS = new Set([
  // Hole identifiers
  'hole_id', 'holeid', 'id', 'holetype',
  'datasource_hole_id',
  'anumber', 'collarid', 'companyholeid', 'company_hole_id', 'company_id',
  // Project codes
  'project_id', 'project_code', 'project', 'projectcode', 'projectid',
  // Geographic coordinates
  'latitude', 'longitude', 'lat', 'lon', 'lng',
  'easting', 'northing', 'x', 'y', 'z',
  'elevation', 'elev', 'rl',
  // Depth / interval columns
  'from', 'to', 'mid', 'depth', 'md',
  'samp_from', 'samp_to', 'sample_from', 'sample_to',
  'depth_from', 'depth_to', 'fromdepth', 'todepth',
  // Geometry / CRS
  'shape', 'geometry', 'crs', 'epsg',
  // Internal / synthetic columns
  'data_source', '_hole_key', '_hole_id_key',
]);

/**
 * Column names (lowercased) that map to the comment display type.
 * These are free-text description columns rendered as labelled interval boxes.
 */
export const COMMENT_COLUMN_NAMES = new Set([
  'comments', 'comment', 'notes', 'note',
  'description', 'remarks', 'remark',
  'log_description', 'struct_comment', 'structcomment',
  'geology_description',
]);

/**
 * Classify columns in a dataset by their display type.
 *
 * Rules applied in order:
 * 1. Columns in HIDDEN_COLUMNS → DISPLAY_HIDDEN
 * 2. Columns in COMMENT_COLUMN_NAMES with ≥1 non-empty value → DISPLAY_COMMENT
 * 3. All-null/empty columns → DISPLAY_HIDDEN (silently dropped)
 * 4. Columns with at least one finite number → DISPLAY_NUMERIC
 * 5. Remaining non-empty columns → DISPLAY_CATEGORICAL
 *
 * @param {Array<Object>} rows - Flat array of row objects (assay or structural points)
 * @returns {{
 *   byType: Object<string, string>,
 *   numericCols: string[],
 *   categoricalCols: string[],
 *   commentCols: string[],
 * }}
 */
// Defines the entry as data, so a column named __proto__ is recorded rather
// than invoking the inherited prototype setter.
function setType(byType, col, type) {
  Object.defineProperty(byType, col, { value: type, writable: true, enumerable: true, configurable: true });
}

export function classifyColumns(rows) {
  if (!rows?.length) {
    return { byType: {}, numericCols: [], categoricalCols: [], commentCols: [] };
  }

  // Collect all column names across all rows
  const allCols = new Set(rows.flatMap((r) => Object.keys(r || {})));
  const byType = {};

  for (const col of allCols) {
    const normalized = col.toLowerCase().trim();

    // Always hidden: ID / coordinate / depth columns
    if (HIDDEN_COLUMNS.has(normalized) || HIDDEN_COLUMNS.has(col)) {
      setType(byType, col, DISPLAY_HIDDEN);
      continue;
    }

    // Comment-type: named text-description columns
    if (COMMENT_COLUMN_NAMES.has(normalized)) {
      const hasValue = rows.some((r) => {
        const v = r[col];
        return v != null && String(v).trim() !== '' && String(v) !== 'null';
      });
      setType(byType, col, hasValue ? DISPLAY_COMMENT : DISPLAY_HIDDEN);
      continue;
    }

    // Classify by content: all-empty → hidden; numeric → numeric; else → categorical
    let hasNumeric = false;
    let hasValue = false;
    for (const r of rows) {
      const v = r[col];
      if (v == null || (typeof v === 'string' && v.trim() === '')) continue;
      hasValue = true;
      if (typeof v === 'number' && Number.isFinite(v)) {
        hasNumeric = true;
        break;
      }
    }

    if (!hasValue) {
      setType(byType, col, DISPLAY_HIDDEN);
    } else if (hasNumeric) {
      setType(byType, col, DISPLAY_NUMERIC);
    } else {
      setType(byType, col, DISPLAY_CATEGORICAL);
    }
  }

  return {
    byType,
    numericCols: Object.entries(byType).filter(([, t]) => t === DISPLAY_NUMERIC).map(([k]) => k),
    categoricalCols: Object.entries(byType).filter(([, t]) => t === DISPLAY_CATEGORICAL).map(([k]) => k),
    commentCols: Object.entries(byType).filter(([, t]) => t === DISPLAY_COMMENT).map(([k]) => k),
  };
}

/**
 * Get the available chart type options for a given display type.
 * Returns NUMERIC options as a fallback for unknown types.
 *
 * @param {string} displayType - One of the DISPLAY_* constants
 * @returns {Array<{value: string, label: string}>}
 */
export function getChartOptions(displayType) {
  return CHART_OPTIONS[displayType] ?? CHART_OPTIONS[DISPLAY_NUMERIC];
}

/**
 * Get the default chart type value for a display type.
 *
 * @param {string} displayType
 * @returns {string}
 */
export function defaultChartType(displayType) {
  const opts = getChartOptions(displayType);
  if (!opts.length) return 'markers+line';
  if (displayType === DISPLAY_NUMERIC) return 'line';
  return opts[0].value;
}
