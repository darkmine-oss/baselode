/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DISPLAY_CATEGORICAL, GRADED_COLOR_BY, isMultiPropertyChartType } from '../data/columnMeta.js';
import { buildIntervalPoints, CATEGORY_PALETTE, numericChartUsesColorBy } from '../viz/drillholeViz.js';
import { getColour, resolveColourMap } from '../viz/colourMap.js';

const MISSING_CATEGORY = /^(nan|null|none)$/i;

// Categories of one column of a hole, by first depth. Cached per hole, since
// every track that uses the column asks for the same list.
const categoryCache = new WeakMap();

/**
 * The distinct categories of a hole's column, in order of first depth.
 * Blank and missing words (nan, null, none) are left out, as the charts
 * leave them out.
 *
 * @param {Object} hole - `{ id, points }`
 * @param {string} column
 * @returns {string[]}
 */
export function categoriesByDepth(hole, column) {
  if (!hole || !column) return [];
  let byColumn = categoryCache.get(hole);
  if (!byColumn) {
    byColumn = new Map();
    categoryCache.set(hole, byColumn);
  }
  if (!byColumn.has(column)) {
    const seen = new Set();
    buildIntervalPoints(hole, column, true)
      .map((point) => ({ ...point, category: `${point?.val ?? ''}`.trim() }))
      .filter((point) => point.category !== '' && !MISSING_CATEGORY.test(point.category))
      .sort((a, b) => Math.min(a.from, a.to) - Math.min(b.from, b.to))
      .forEach((point) => seen.add(point.category));
    byColumn.set(column, [...seen]);
  }
  return byColumn.get(column);
}

/**
 * The category column a track's colours (and so its legend) come from: its
 * own property for a category track, or the column a single numeric chart is
 * coloured by. `null` when the track draws no categories.
 *
 * @param {Object} track - A normalised strip-log track.
 * @param {string[]} categoricalCols
 * @returns {string|null}
 */
export function legendColumnForTrack(track, categoricalCols = []) {
  const chartType = track?.chartType;
  if (track?.displayType === DISPLAY_CATEGORICAL || chartType === 'categorical') {
    return track.property ?? null;
  }
  if (isMultiPropertyChartType(chartType)) return null;
  const column = track?.colorBy;
  if (!column || column === GRADED_COLOR_BY || column === track.property || !categoricalCols.includes(column)) return null;
  // Charts that keep their own colouring ignore colour-by, so draw no key.
  if (!numericChartUsesColorBy(chartType, { stepped: track.stepped, fillArea: track.fillArea })) return null;
  return column;
}

/**
 * One colour per category for every category column the tracks use, so a
 * category has the same colour in every track of the widget. A colour map
 * given on any track that uses the column wins for the categories it names;
 * the rest take the category palette in order of first depth.
 *
 * @param {Object} hole
 * @param {Object[]} tracks - Normalised tracks.
 * @param {string[]} categoricalCols
 * @returns {Map<string, {colourMap: Object.<string,string>, items: {label: string, color: string}[]}>}
 */
export function buildSharedCategoryColours(hole, tracks = [], categoricalCols = []) {
  const mapsByColumn = new Map();
  tracks.forEach((track) => {
    const column = legendColumnForTrack(track, categoricalCols);
    if (!column) return;
    if (!mapsByColumn.has(column)) mapsByColumn.set(column, []);
    if (track.colourMap != null) mapsByColumn.get(column).push(resolveColourMap(track.colourMap));
  });

  const shared = new Map();
  mapsByColumn.forEach((maps, column) => {
    const items = categoriesByDepth(hole, column).map((category, index) => {
      const named = maps.reduce(
        (found, map) => found ?? getColour(category, map, null),
        null
      );
      return { label: category, color: named ?? CATEGORY_PALETTE[index % CATEGORY_PALETTE.length] };
    });
    shared.set(column, {
      colourMap: Object.fromEntries(items.map((item) => [item.label, item.color])),
      items,
    });
  });
  return shared;
}

/**
 * One key per category column from the legends the tracks drew: each
 * column's categories once, in the shared order, then anything only a chart
 * drew (such as uncategorised points).
 *
 * @param {{column: string, items: {label: string, color: string}[]}[]} legends - In track order.
 * @param {Map} sharedColours - From {@link buildSharedCategoryColours}.
 * @returns {{column: string, items: {label: string, color: string}[]}[]}
 */
export function mergeCategoryLegends(legends = [], sharedColours = new Map()) {
  const byColumn = new Map();
  legends.forEach((legend) => {
    if (!legend?.column || !legend.items?.length) return;
    if (!byColumn.has(legend.column)) byColumn.set(legend.column, new Map());
    const seen = byColumn.get(legend.column);
    // By name and colour: a category named like the no-data entry keeps
    // its own swatch.
    legend.items.forEach((item) => {
      const key = `${item.label}\u0000${item.color}`;
      if (!seen.has(key)) seen.set(key, item);
    });
  });
  return [...byColumn].map(([column, seen]) => {
    // A shared category is known by its name and colour; anything else
    // (no-data points) follows the column's categories.
    const rank = new Map((sharedColours.get(column)?.items ?? [])
      .map((item, index) => [`${item.label}\u0000${item.color}`, index]));
    const keyOf = (item) => `${item.label}\u0000${item.color}`;
    const items = [...seen.values()];
    const known = items.filter((item) => rank.has(keyOf(item)))
      .sort((a, b) => rank.get(keyOf(a)) - rank.get(keyOf(b)));
    const extra = items.filter((item) => !rank.has(keyOf(item)));
    return { column, items: [...known, ...extra] };
  });
}

/**
 * Legend entries read from the traces a chart drew: one per name and
 * colour, so two series that share a label but not a colour both stay.
 * Traces Plotly would leave out of its legend are skipped unless
 * `includeHidden` is set (category bands hide theirs, as the widget draws
 * the key).
 *
 * @param {Object[]} plotData
 * @param {{includeHidden?: boolean}} [options]
 * @returns {{label: string, color: string}[]}
 */
export function seriesLegendItems(plotData, { includeHidden = false } = {}) {
  if (!Array.isArray(plotData)) return [];
  const seen = new Set();
  return plotData
    .map((trace) => {
      if (!trace?.name || (trace.showlegend === false && !includeHidden)) return null;
      const color = [trace.marker?.color, trace.line?.color, trace.fillcolor]
        .find((value) => typeof value === 'string');
      const key = `${trace.name}\u0000${color}`;
      if (!color || seen.has(key)) return null;
      seen.add(key);
      return { label: String(trace.name), color };
    })
    .filter(Boolean);
}
