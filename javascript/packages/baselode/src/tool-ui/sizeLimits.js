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
// 3d-scene   holes       entries in drillholes.holes
//            tracePoints trace points summed over all holes
//            stripLogs   entries in stripLogs
//            structures  entries in structuralDiscs.structures
//            blocks      rows in blocks.data
// raster     cells       cells in each band (rows x columns)
// charts     rows        entries in rows
export const BASELODE_TOOL_UI_SIZE_LIMITS = Object.freeze({
  'strip-log': Object.freeze({ points: 1000 }),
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
  if (!Number.isInteger(seed)) throw new TypeError('seed must be a whole number.');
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

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const present = (value) => value != null && !(typeof value === 'string' && value.trim() === '');
// The strip-log renderer skips these category strings as missing.
const presentCategory = (value) => present(value)
  && !(typeof value === 'string' && /^(nan|null|none)$/i.test(value.trim()));
const scalar = (value) => ['string', 'number', 'boolean'].includes(typeof value);

function sortDepth(point) {
  if (finite(point?.from)) return point.from;
  if (finite(point?.depth)) return point.depth;
  return Infinity;
}

function length(point) {
  return finite(point.from) && finite(point.to) && point.to > point.from ? point.to - point.from : null;
}

// Weights for a group's rows that hold a value: interval lengths when every
// such row has one, otherwise one each.
function weights(rows) {
  const lengths = rows.map(length);
  return lengths.every((value) => value != null) ? lengths : rows.map(() => 1);
}

function mergeGroup(group, types) {
  const merged = {};
  const keys = [...new Set(group.flatMap((point) => Object.keys(point)))];
  for (const key of keys) {
    if (key === 'from') {
      const values = group.map((point) => point.from).filter(finite);
      merged.from = values.length ? values.reduce((low, value) => Math.min(low, value)) : group.find((point) => key in point).from;
    } else if (key === 'to') {
      const values = group.map((point) => point.to).filter(finite);
      merged.to = values.length ? values.reduce((high, value) => Math.max(high, value)) : group.find((point) => key in point).to;
    } else if (key === 'depth') {
      const values = group.map((point) => point.depth).filter(finite);
      merged.depth = values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : group.find((point) => key in point).depth;
    } else if (types[key] === DISPLAY_NUMERIC) {
      const rows = group.filter((point) => finite(point[key]));
      if (!rows.length) {
        merged[key] = null;
        continue;
      }
      const rowWeights = weights(rows);
      let total = 0;
      let weightSum = 0;
      rows.forEach((point, index) => {
        total += point[key] * rowWeights[index];
        weightSum += rowWeights[index];
      });
      merged[key] = total / weightSum;
    } else if (types[key] === DISPLAY_CATEGORICAL) {
      // The value covering the most depth (or the most rows); first seen wins ties.
      const rows = group.filter((point) => presentCategory(point[key]));
      if (!rows.length) {
        merged[key] = null;
        continue;
      }
      const rowWeights = weights(rows);
      const totals = new Map();
      rows.forEach((point, index) => {
        totals.set(point[key], (totals.get(point[key]) ?? 0) + rowWeights[index]);
      });
      let best;
      let bestWeight = -Infinity;
      for (const [value, weight] of totals) {
        if (weight > bestWeight) {
          best = value;
          bestWeight = weight;
        }
      }
      merged[key] = best;
    } else {
      // Ids, comments and other columns: the first value given.
      const first = group.find((point) => present(point[key]));
      merged[key] = first ? first[key] : group.find((point) => key in point)[key];
    }
  }
  return merged;
}

// A row the renderer can place: an interval (from and to) or a depth.
const positioned = (point) => (finite(point.from) && finite(point.to)) || finite(point.depth);

// Deepest point a row reaches.
const reach = (point) => (finite(point.from) && finite(point.to) ? Math.max(point.from, point.to) : point.depth);

// Split sorted rows where an interval starts below everything above it, so
// a merged row never spans depths that were not sampled.
function sampledRuns(sorted) {
  const runs = [];
  let run = [];
  let bottom = -Infinity;
  for (const point of sorted) {
    if (run.length && length(point) != null && point.from > bottom) {
      runs.push(run);
      run = [];
      bottom = -Infinity;
    }
    run.push(point);
    bottom = Math.max(bottom, reach(point));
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
 * Merge neighbouring strip-log rows so at most `maxPoints` remain. Rows the
 * renderer cannot place (no from and to, and no depth) are dropped. Rows are
 * sorted by depth (from, else depth) and split where an interval starts
 * below every row above it, so no merged row spans an unsampled gap; each
 * run is joined in groups of one size. Each merged row spans its group (from = smallest from, to = largest to, depth =
 * mean depth); numbers become the interval-length-weighted mean (plain mean
 * when a row has no length); categories take the value covering the most
 * depth; other columns, and columns holding objects or arrays, keep their
 * first value. Missing values, and the category strings nan, null and none,
 * are skipped. `options.categorical` lists columns to merge as categories
 * even when they hold numbers, such as the property of a categorical track
 * with numeric codes. Throws a RangeError when the gaps leave more runs
 * than `maxPoints`. Use it to fit a long hole's `hole.points` under the
 * recommended size.
 */
export function mergeBaselodeStripLogPoints(points, maxPoints, options = {}) {
  if (!Array.isArray(points)) throw new TypeError('points must be an array.');
  requireMax(maxPoints, 'maxPoints');
  if (points.length <= maxPoints) return points.slice();
  if (!points.every((point) => point && typeof point === 'object' && !Array.isArray(point))) {
    throw new TypeError('Every strip-log point must be an object.');
  }
  const sorted = points
    .map((point, index) => ({ point, index, depth: sortDepth(point) }))
    .filter(({ point }) => positioned(point))
    .sort((a, b) => (a.depth - b.depth) || (a.index - b.index))
    .map(({ point }) => point);
  const { categorical = [] } = options;
  if (!Array.isArray(categorical)) throw new TypeError('options.categorical must be an array of column names.');
  const types = { ...classifyColumns(sorted).byType };
  for (const column of categorical) {
    if (column in types) types[column] = DISPLAY_CATEGORICAL;
  }
  for (const column of Object.keys(types)) {
    if (sorted.some((point) => present(point[column]) && !scalar(point[column]))) types[column] = null;
  }
  const runs = sampledRuns(sorted);
  if (runs.length > maxPoints) {
    throw new RangeError(
      `The rows form ${runs.length} runs separated by unsampled gaps; maxPoints must be at least ${runs.length}.`,
    );
  }
  const size = groupSize(runs, sorted.length, maxPoints);
  const merged = [];
  for (const run of runs) {
    for (let start = 0; start < run.length; start += size) {
      merged.push(mergeGroup(run.slice(start, start + size), types));
    }
  }
  return merged;
}
