/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Data for the collar map: collars and traces as GeoJSON in longitude and
// latitude, their colours, sizes and legend, and the map style for a
// basemap. Nothing here loads MapLibre, so it can be tested without WebGL.

import { normaliseCrs, transformPoints } from '../extent/crs.js';
import { asNumeric, buildCategoricalColourResolver } from './analyticsViz.js';
import {
  ASSAY_COLOR_PALETTE_10,
  buildEqualRangeColorScale,
  getEqualRangeBinIndex,
} from './assayColorScale.js';

const GEOGRAPHIC = 'EPSG:4326';
// Web Mercator, which MapLibre draws, stops short of the poles.
const MAX_LATITUDE = 85.0511;
const DEFAULT_COLOUR = '#c8a24a';
const NO_VALUE_COLOUR = '#94a3b8';
const NO_VALUE_KEY = '\u0000none';
const DEFAULT_RADIUS = 5;
const MIN_RADIUS = 4;
const MAX_RADIUS = 12;

/**
 * Basemaps a collar map can draw by name. Every tile service asks for a
 * credit; the map shows it in a small button that folds away once the user
 * moves the map.
 */
export const BASELODE_COLLAR_MAP_BASEMAPS = Object.freeze({
  satellite: Object.freeze({
    type: 'raster',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    maxzoom: 19,
    attribution: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  }),
});

function emptyStyle(background) {
  return {
    version: 8,
    sources: {},
    layers: [{ id: 'baselode-background', type: 'background', paint: { 'background-color': background } }],
  };
}

/**
 * The MapLibre style for a basemap.
 *
 * Parameters
 * ----------
 * basemap : string | object | undefined
 *     'satellite' (the default) or 'none'; any other string is a MapLibre
 *     style URL, and an object is a MapLibre style.
 * background : string
 *     Colour under the tiles, and the whole map for 'none'.
 *
 * Returns
 * -------
 * string | object
 */
export function collarMapStyle(basemap, background) {
  if (basemap && typeof basemap === 'object') return basemap;
  const name = basemap ?? 'satellite';
  if (name === 'none') return emptyStyle(background);
  const preset = BASELODE_COLLAR_MAP_BASEMAPS[name];
  if (!preset) return name;
  const style = emptyStyle(background);
  style.sources[`baselode-${name}`] = { ...preset, tiles: [...preset.tiles] };
  style.layers.push({ id: `baselode-${name}`, type: 'raster', source: `baselode-${name}` });
  return style;
}

/**
 * The credits a MapLibre style's sources ask for, without repeats.
 *
 * Parameters
 * ----------
 * style : object | null
 *     A loaded style (`map.getStyle()`).
 *
 * Returns
 * -------
 * string[]
 */
export function styleAttributions(style) {
  const seen = new Set();
  Object.values(style?.sources || {}).forEach((source) => {
    const text = typeof source?.attribution === 'string' ? source.attribution.trim() : '';
    if (text) seen.add(text);
  });
  return [...seen];
}

function present(value) {
  return value != null && !(typeof value === 'string' && value.trim() === '');
}

function isNumericColumn(rows, column) {
  let any = false;
  for (const row of rows) {
    const value = row?.[column];
    if (!present(value)) continue;
    if (typeof value === 'boolean' || asNumeric(value) == null) return false;
    any = true;
  }
  return any;
}

// Colour per collar, and the legend that explains it.
function colouring(collars, colorBy, colourMap) {
  if (!colorBy) {
    return { colourOf: () => [DEFAULT_COLOUR, null], legend: null };
  }
  const noValue = { key: NO_VALUE_KEY, label: 'No value', color: NO_VALUE_COLOUR };
  if (isNumericColumn(collars, colorBy) && !colourMap) {
    const scale = buildEqualRangeColorScale(
      collars.map((collar) => asNumeric(collar?.[colorBy])).filter((value) => value != null),
      ASSAY_COLOR_PALETTE_10,
    );
    // Bins sharing one value range (all collars equal) show once.
    const items = [];
    const used = new Set();
    let missing = false;
    const colourOf = (collar) => {
      const value = asNumeric(collar?.[colorBy]);
      const index = value == null ? -1 : getEqualRangeBinIndex(value, scale);
      if (index < 0) {
        missing = true;
        return [NO_VALUE_COLOUR, NO_VALUE_KEY];
      }
      used.add(index);
      return [scale.colors[index], `bin:${index}`];
    };
    const legend = () => {
      scale.bins.forEach((bin) => {
        if (!used.has(bin.index)) return;
        if (items.some((item) => item.label === bin.label)) return;
        items.push({ key: `bin:${bin.index}`, label: bin.label, color: scale.colors[bin.index] });
      });
      if (missing) items.push(noValue);
      return { title: colorBy, kind: 'numeric', items };
    };
    return { colourOf, legend };
  }
  const resolve = buildCategoricalColourResolver(colourMap);
  const order = [];
  const seen = new Set();
  let missing = false;
  const colourOf = (collar) => {
    const value = collar?.[colorBy];
    if (!present(value)) {
      missing = true;
      return [NO_VALUE_COLOUR, NO_VALUE_KEY];
    }
    const key = String(value).trim();
    if (!seen.has(key)) {
      seen.add(key);
      order.push(key);
    }
    return [resolve(key), key];
  };
  const legend = () => ({
    title: colorBy,
    kind: 'categorical',
    items: [
      ...order.map((key) => ({ key, label: key, color: resolve(key) })),
      ...(missing ? [noValue] : []),
    ],
  });
  return { colourOf, legend };
}

// Radius in pixels per collar: area grows with the value.
function sizing(collars, sizeBy) {
  if (!sizeBy) return () => DEFAULT_RADIUS;
  const values = collars.map((collar) => asNumeric(collar?.[sizeBy])).filter((value) => value != null);
  if (!values.length) return () => DEFAULT_RADIUS;
  const low = Math.min(...values);
  const high = Math.max(...values);
  return (collar) => {
    const value = asNumeric(collar?.[sizeBy]);
    if (value == null) return MIN_RADIUS;
    if (high === low) return DEFAULT_RADIUS;
    const share = Math.sqrt((value - low) / (high - low));
    return MIN_RADIUS + share * (MAX_RADIUS - MIN_RADIUS);
  };
}

function finitePair(x, y) {
  return Number.isFinite(x) && Number.isFinite(y);
}

function onEarth([longitude, latitude]) {
  return finitePair(longitude, latitude)
    && Math.abs(longitude) <= 180 && Math.abs(latitude) <= MAX_LATITUDE;
}

/**
 * Collars and traces ready to draw, or the reason they cannot be.
 *
 * Parameters
 * ----------
 * options : object
 *     `collars` (rows with `id`, `x`, `y` and other properties), `crs` of
 *     x and y (default EPSG:4326, x longitude and y latitude), `colorBy`,
 *     `colourMap`, `sizeBy` and `traces` (`[{ holeId, path: [[x, y], ...] }]`
 *     in the same CRS).
 *
 * Returns
 * -------
 * object
 *     `{ error }` when nothing can be drawn; otherwise `collars` and `traces`
 *     as GeoJSON FeatureCollections in longitude and latitude, `bounds`
 *     `[[west, south], [east, north]]`, `legend` (`{ title, kind, items }`
 *     or null), `geographic` (x and y are longitude and latitude) and
 *     `skipped` (collars without usable coordinates).
 */
export function prepareCollarMap({ collars = [], crs, colorBy, colourMap, sizeBy, traces = [] } = {}) {
  let source;
  try {
    source = normaliseCrs(crs ?? GEOGRAPHIC, 'The collar map');
  } catch (error) {
    return { error: `The collar map can't read the coordinate system ${String(crs)}. Use an EPSG code such as EPSG:28350, or a proj4 definition.` };
  }
  const geographic = source === GEOGRAPHIC;
  const rowIndexes = [];
  const rows = [];
  collars.forEach((collar, index) => {
    if (!collar || !finitePair(Number(collar.x), Number(collar.y))) return;
    rows.push(collar);
    rowIndexes.push(index);
  });
  if (geographic && crs == null && rows.some((collar) => Math.abs(collar.x) > 180 || Math.abs(collar.y) > 90)) {
    return { error: 'These collar coordinates look like eastings and northings. Give their coordinate system as crs, for example EPSG:28350 for MGA zone 50.' };
  }
  const positions = transformPoints(source, GEOGRAPHIC, rows.map((collar) => [Number(collar.x), Number(collar.y)]));
  const { colourOf, legend } = colouring(rows, colorBy, colourMap);
  const radiusOf = sizing(rows, sizeBy);
  const colourByHole = new Map();
  const features = [];
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  rows.forEach((collar, index) => {
    const position = positions[index];
    if (!onEarth(position)) return;
    const [colour, legendKey] = colourOf(collar);
    colourByHole.set(String(collar.id), [colour, legendKey]);
    features.push({
      type: 'Feature',
      id: features.length,
      geometry: { type: 'Point', coordinates: position },
      properties: {
        holeId: String(collar.id),
        row: rowIndexes[index],
        colour,
        radius: radiusOf(collar),
        legendKey,
      },
    });
    west = Math.min(west, position[0]);
    east = Math.max(east, position[0]);
    south = Math.min(south, position[1]);
    north = Math.max(north, position[1]);
  });
  const skipped = collars.length - features.length;
  if (!features.length) {
    return { error: geographic
      ? 'None of the collars has a longitude and latitude on the map. If x and y are eastings and northings, give their coordinate system as crs.'
      : `None of the collars has coordinates that can be placed on the map in ${source}.` };
  }
  const traceFeatures = [];
  (traces || []).forEach((trace) => {
    const points = (trace?.path || []).filter((point) => Array.isArray(point) && finitePair(Number(point[0]), Number(point[1])));
    const line = transformPoints(source, GEOGRAPHIC, points.map((point) => [Number(point[0]), Number(point[1])]))
      .filter(onEarth);
    if (line.length < 2) return;
    const holeId = String(trace.holeId);
    const [colour, legendKey] = colourByHole.get(holeId) ?? [NO_VALUE_COLOUR, null];
    traceFeatures.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: line },
      properties: { holeId, colour, legendKey },
    });
    line.forEach(([longitude, latitude]) => {
      west = Math.min(west, longitude);
      east = Math.max(east, longitude);
      south = Math.min(south, latitude);
      north = Math.max(north, latitude);
    });
  });
  return {
    error: null,
    collars: { type: 'FeatureCollection', features },
    traces: { type: 'FeatureCollection', features: traceFeatures },
    bounds: [[west, south], [east, north]],
    legend: legend ? legend() : null,
    geographic,
    skipped,
  };
}
