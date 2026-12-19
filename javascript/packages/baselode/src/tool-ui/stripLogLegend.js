/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { DISPLAY_CATEGORICAL, isMultiPropertyChartType } from '../data/columnMeta.js';
import { buildIntervalPoints, CATEGORY_PALETTE } from '../viz/drillholeViz.js';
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
  if (!column || column === track.property || !categoricalCols.includes(column)) return null;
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
 * Legend entries for a chart's own series (assays on a multi-property
 * chart), read from the traces Plotly would have listed.
 *
 * @param {Object[]} plotData
 * @returns {{label: string, color: string}[]}
 */
export function seriesLegendItems(plotData) {
  if (!Array.isArray(plotData)) return [];
  const seen = new Set();
  return plotData
    .map((trace) => {
      if (!trace || trace.showlegend === false || !trace.name || seen.has(trace.name)) return null;
      const color = [trace.marker?.color, trace.line?.color, trace.fillcolor]
        .find((value) => typeof value === 'string');
      if (!color) return null;
      seen.add(trace.name);
      return { label: trace.name, color };
    })
    .filter(Boolean);
}
