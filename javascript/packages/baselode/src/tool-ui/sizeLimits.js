/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { classifyColumns, DISPLAY_CATEGORICAL, DISPLAY_NUMERIC } from '../data/columnMeta.js';

// Recommended largest size of each widget's data. A Tool UI result goes into
// the chat transcript and usually back into the model's context, so these
// keep it to tens of thousands of tokens and quick to draw. They are guidance,
// not checks: larger results still validate and draw. Python reads the same
// numbers from the generated tool_ui_definitions.json.
//
// strip-log  points      rows in hole.points
// strip-log-grid holes   entries in holes
//            points      rows in holes[].points summed over all holes
// 3d-scene   holes       entries in drillholes.holes
//            tracePoints trace points summed over all holes
//            stripLogs   entries in stripLogs
//            structures  entries in structuralDiscs.structures
//            blocks      rows in blocks.data
// raster     cells       cells in each band (rows x columns)
// charts     rows        entries in rows
// collar-map collars     entries in collars
//            tracePoints path points summed over all traces
export const BASELODE_TOOL_UI_SIZE_LIMITS = Object.freeze({
  'strip-log': Object.freeze({ points: 1000 }),
  'strip-log-grid': Object.freeze({ holes: 10, points: 3000 }),
  '3d-scene': Object.freeze({
    holes: 200,
    tracePoints: 20000,
    stripLogs: 50,
    structures: 2000,
    blocks: 20000,
  }),
  'geophysics-raster': Object.freeze({ cells: 40000 }),
  'scatter-plot': Object.freeze({ rows: 2000 }),
  'histogram-plot': Object.freeze({ rows: 2000 }),
  'box-plot': Object.freeze({ rows: 2000 }),
  'violin-plot': Object.freeze({ rows: 2000 }),
  'ternary-plot': Object.freeze({ rows: 2000 }),
  'collar-map': Object.freeze({ collars: 2000, tracePoints: 20000 }),
});

/** A whole number with thousands separators, as the descriptions print it. */
export function formatSizeLimit(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function requireMax(max, name) {
  if (!Number.isInteger(max) || max < 1) {
    throw new TypeError(`${name} must be a whole number of at least 1.`);
  }
}

// mulberry32: a small seeded generator that Python reproduces exactly
// (baselode.tool_ui.limits), so both languages pick the same rows.
function seededRandom(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Indexes of a seeded random sample of `maxRows` out of `count`, in
 * ascending order. Every index is equally likely to be chosen.
 */
export function sampleBaselodeToolUiIndexes(count, maxRows, options = {}) {
  requireMax(maxRows, 'maxRows');
  if (!Number.isInteger(count) || count < 0) throw new TypeError('count must be a whole number.');
  const { seed = 0 } = options;
  // Safe integers only, so Python, which keeps every digit, uses the same seed.
  if (!Number.isSafeInteger(seed)) throw new TypeError('seed must be a whole number within ±(2^53 - 1).');
  if (count <= maxRows) return Array.from({ length: count }, (_, index) => index);
  // Selection sampling (Knuth's algorithm S): one pass, exactly maxRows picks.
  const random = seededRandom(seed);
  const picked = [];
  for (let index = 0; index < count && picked.length < maxRows; index += 1) {
    if (random() * (count - index) < maxRows - picked.length) picked.push(index);
  }
  return picked;
}

/**
 * A seeded random sample of at most `maxRows` rows, kept in their original
 * order. The same rows and seed always give the same sample. Use it to thin
 * the `rows` of the chart widgets.
 */
export function sampleBaselodeToolUiRows(rows, maxRows, options = {}) {
  if (!Array.isArray(rows)) throw new TypeError('rows must be an array.');
  return sampleBaselodeToolUiIndexes(rows.length, maxRows, options).map((index) => rows[index]);
}

const present = (value) => value != null && !(typeof value === 'string' && value.trim() === '');
const scalar = (value) => ['string', 'number', 'boolean'].includes(typeof value);

// The strip-log renderer (buildIntervalPoints) reads a row's depths from
// the first of these keys that is given, and converts values with Number().
const FROM_KEYS = ['from', 'samp_from', 'sample_from', 'fromdepth', 'from_depth', 'depth_from'];
const TO_KEYS = ['to', 'samp_to', 'sample_to', 'todepth', 'to_depth', 'depth_to'];
const DEPTH_KEYS = ['depth', 'md'];
const POSITION_KEYS = new Set([...FROM_KEYS, ...TO_KEYS, ...DEPTH_KEYS]);

// Number() on a JSON scalar; objects and arrays count as missing.
function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' || typeof value === 'boolean') return Number(value);
  return NaN;
}

function firstGiven(point, keys) {
  for (const key of keys) {
    if (point[key] != null) return point[key];
  }
  return undefined;
}

// Where the renderer draws a row: { top, bottom } in metres, or null when it
// skips the row (no usable depths, or an interval whose to is above its from).
function placement(point) {
  let top = toNumber(firstGiven(point, FROM_KEYS));
  let bottom = toNumber(firstGiven(point, TO_KEYS));
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) {
    const depth = toNumber(firstGiven(point, DEPTH_KEYS));
    if (Number.isFinite(depth)) {
      top = depth;
      bottom = depth;
    }
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom < top) return null;
  return { top, bottom };
}

// A category as the renderer draws it, or null when it skips the value.
function categoryText(value) {
  if (!scalar(value)) return null;
  const text = String(value).trim();
  return text === '' || /^(nan|null|none)$/i.test(text) ? null : text;
}

/**
 * Top and bottom, in metres, of the rows a strip log draws: [top, bottom]
 * (equal when every row sits at one depth), or null when it draws none.
 */
export function stripLogDepthExtent(points) {
  let top = Infinity;
  let bottom = -Infinity;
  (points || []).forEach((point) => {
    const placed = point && typeof point === 'object' ? placement(point) : null;
    if (!placed) return;
    top = Math.min(top, placed.top);
    bottom = Math.max(bottom, placed.bottom);
  });
  return top <= bottom ? [top, bottom] : null;
}

// Metres covered by a set of rows, counting overlaps once.
function coveredLength(rows) {
  const ordered = [...rows].sort((a, b) => (a.top - b.top) || (a.bottom - b.bottom));
  let total = 0;
  let start = null;
  let end = null;
  for (const { top, bottom } of ordered) {
    if (end === null) {
      start = top;
      end = bottom;
    } else if (top > end) {
      total += end - start;
      start = top;
      end = bottom;
    } else {
      end = Math.max(end, bottom);
    }
  }
  return end === null ? 0 : total + (end - start);
}

// Merge a group of placed rows ({ point, top, bottom }). A lone row is kept as
// it is. Several intervals become one interval (from, to); several samples
// become one point at their mean depth (depth), so they never make up an
// interval nobody measured. Their own depth keys are replaced.
function mergeGroup(group, types, samples) {
  if (group.length === 1) return { ...group[0].point };
  const merged = {};
  if (samples) {
    merged.depth = group.reduce((sum, row) => sum + row.top, 0) / group.length;
  } else {
    merged.from = group.reduce((low, row) => Math.min(low, row.top), Infinity);
    merged.to = group.reduce((high, row) => Math.max(high, row.bottom), -Infinity);
  }
  const keys = [...new Set(group.flatMap(({ point }) => Object.keys(point)))]
    .filter((key) => !POSITION_KEYS.has(key));
  const weight = (row) => (samples ? 1 : row.bottom - row.top);
  for (const key of keys) {
    if (types[key] === DISPLAY_NUMERIC) {
      // Numbers as the renderer reads them: Number() of every given value.
      const rows = group.filter(({ point }) => point[key] != null && point[key] !== ''
        && Number.isFinite(toNumber(point[key])));
      let total = 0;
      let weightSum = 0;
      for (const row of rows) {
        total += toNumber(row.point[key]) * weight(row);
        weightSum += weight(row);
      }
      merged[key] = rows.length ? total / weightSum : null;
    } else if (types[key] === DISPLAY_CATEGORICAL) {
      // The category covering the most depth, counting overlaps once (or
      // the most samples); first seen wins ties. Values that draw as the
      // same text are one category.
      const byText = new Map();
      for (const row of group) {
        const text = categoryText(row.point[key]);
        if (text === null) continue;
        if (!byText.has(text)) byText.set(text, { value: row.point[key], rows: [] });
        byText.get(text).rows.push(row);
      }
      let best = null;
      let bestWeight = -Infinity;
      for (const { value, rows } of byText.values()) {
        const covered = samples ? rows.length : coveredLength(rows);
        if (covered > bestWeight) {
          best = value;
          bestWeight = covered;
        }
      }
      merged[key] = best;
    } else {
      // Ids, comments, nested values and other columns: the first value given.
      const first = group.find(({ point }) => present(point[key]));
      merged[key] = first ? first.point[key] : group.find(({ point }) => key in point).point[key];
    }
  }
  return merged;
}

// Gaps smaller than this (1 µm) are floating-point noise, such as 3 * 0.1.
const GAP_TOLERANCE = 1e-6;

// Split intervals, sorted by top, where one starts below every interval
// above it, so a merged interval never spans depths that were not sampled.
function sampledRuns(intervals) {
  const runs = [];
  let run = [];
  let bottom = -Infinity;
  for (const row of intervals) {
    if (run.length && row.top - bottom > GAP_TOLERANCE) {
      runs.push(run);
      run = [];
      bottom = -Infinity;
    }
    run.push(row);
    bottom = Math.max(bottom, row.bottom);
  }
  if (run.length) runs.push(run);
  return runs;
}

// Smallest group size that splits every run into at most maxPoints groups in all.
function groupSize(runs, total, maxPoints) {
  const groups = (size) => runs.reduce((sum, run) => sum + Math.ceil(run.length / size), 0);
  let low = Math.ceil(total / maxPoints);
  let high = runs.reduce((largest, run) => Math.max(largest, run.length), 1);
  if (low >= high) return low;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (groups(middle) <= maxPoints) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * Merge neighbouring strip-log rows so at most `maxPoints` remain. Rows are
 * placed as the strip-log renderer places them: depths from `from`/`to` (or
 * aliases such as `samp_from`), else `depth` or `md`, read with Number(); a
 * row the renderer skips (no depths, or `to` above `from`) is dropped.
 * Intervals are split where one starts below every interval above it, so no
 * merged interval spans an unsampled gap. Depth samples merge only with
 * each other. Each run is joined in groups of one size, and the result is
 * sorted by depth. A merged interval gets `from` (shallowest) and `to`
 * (deepest); merged samples get `depth` (mean); their old depth keys are
 * dropped. Numbers become the interval-length-weighted mean (a plain mean
 * for samples); categories take the value covering the most depth, counting
 * overlaps once; other columns, and columns holding objects or arrays, keep
 * their first value. A row merged with no others is returned unchanged.
 * Missing values, and the category strings nan, null and none, are skipped.
 * `options.categorical` lists columns to merge as categories even when they
 * hold numbers, such as the property of a categorical track with numeric
 * codes. Throws a RangeError when the gaps leave more runs than
 * `maxPoints`. Use it to fit a long hole's `hole.points` under the
 * recommended size.
 */
export function mergeBaselodeStripLogPoints(points, maxPoints, options = {}) {
  if (!Array.isArray(points)) throw new TypeError('points must be an array.');
  requireMax(maxPoints, 'maxPoints');
  if (points.length <= maxPoints) return points.slice();
  if (!points.every((point) => point && typeof point === 'object' && !Array.isArray(point))) {
    throw new TypeError('Every strip-log point must be an object.');
  }
  const { categorical = [] } = options;
  if (!Array.isArray(categorical)) throw new TypeError('options.categorical must be an array of column names.');
  const placed = points
    .map((point, index) => ({ point, index, place: placement(point) }))
    .filter(({ place }) => place !== null)
    .map(({ point, index, place }) => ({ point, index, top: place.top, bottom: place.bottom }))
    .sort((a, b) => (a.top - b.top) || (a.index - b.index));
  const types = { ...classifyColumns(placed.map(({ point }) => point)).byType };
  for (const column of categorical) {
    if (column in types) types[column] = DISPLAY_CATEGORICAL;
  }
  for (const column of Object.keys(types)) {
    if (placed.some(({ point }) => present(point[column]) && !scalar(point[column]))) types[column] = null;
  }
  // Intervals merge with intervals, within runs that have no gap; depth
  // samples (and zero-length intervals) merge with each other.
  const samples = placed.filter((row) => row.bottom === row.top);
  const runs = sampledRuns(placed.filter((row) => row.bottom > row.top));
  if (samples.length) runs.push(samples);
  if (runs.length > maxPoints) {
    throw new RangeError(
      `The rows form ${runs.length} runs separated by unsampled gaps; maxPoints must be at least ${runs.length}.`,
    );
  }
  const size = groupSize(runs, placed.length, maxPoints);
  const merged = [];
  for (const run of runs) {
    for (let start = 0; start < run.length; start += size) {
      const group = run.slice(start, start + size);
      const point = mergeGroup(group, types, run === samples);
      // Sort by where the merged row is drawn: its top, or a merged sample's mean depth.
      const top = run === samples && group.length > 1 ? point.depth : group[0].top;
      merged.push({ point, top, index: merged.length });
    }
  }
  return merged
    .sort((a, b) => (a.top - b.top) || (a.index - b.index))
    .map(({ point }) => point);
}
