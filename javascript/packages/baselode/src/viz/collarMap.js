/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Data for the collar map: collars and traces as GeoJSON in longitude and
// latitude, their colours, sizes and legend, and the map style for a
// basemap. Nothing here loads MapLibre, so it can be tested without WebGL.

import proj4 from 'proj4';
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
    // Text stays text, even when it reads as a number ("01" and "1").
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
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
  let low = Infinity;
  let high = -Infinity;
  values.forEach((value) => {
    if (value < low) low = value;
    if (value > high) high = value;
  });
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

// A coordinate as a number: missing and blank values are NaN, not 0.
function coordinate(value) {
  if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return NaN;
  return Number(value);
}

function wrapLongitude(longitude) {
  if (longitude >= -180 && longitude <= 180) return longitude;
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

// Each vertex moved by whole turns to sit next to the one before, so a
// line across the antimeridian is drawn short, not around the world.
function unwrapLine(line) {
  const out = [];
  line.forEach(([longitude, latitude]) => {
    const previous = out[out.length - 1];
    const turns = previous ? Math.round((previous[0] - longitude) / 360) : 0;
    out.push([longitude + 360 * turns, latitude]);
  });
  return out;
}

function onEarth([longitude, latitude]) {
  return finitePair(longitude, latitude)
    && Math.abs(longitude) <= 180 && Math.abs(latitude) <= MAX_LATITUDE;
}

function isGeographic(crs) {
  try {
    return proj4.Proj(crs).projName === 'longlat';
  } catch (error) {
    return false;
  }
}

// [west, east] of the shortest longitude interval holding every longitude:
// west > east when it crosses the antimeridian, as MapLibre reads bounds.
function longitudeSpan(longitudes) {
  const sorted = [...longitudes].sort((a, b) => a - b);
  let gap = sorted[0] + 360 - sorted[sorted.length - 1];
  let west = sorted[0];
  let east = sorted[sorted.length - 1];
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index] - sorted[index - 1] > gap) {
      gap = sorted[index] - sorted[index - 1];
      west = sorted[index];
      east = sorted[index - 1];
    }
  }
  return [west, east];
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
 *     in the same CRS; traces of holes not among the collars are left out).
 *
 * Returns
 * -------
 * object
 *     `{ error }` when nothing can be drawn; otherwise `collars` and `traces`
 *     as GeoJSON FeatureCollections in longitude and latitude, `bounds`
 *     `[[west, south], [east, north]]` (west > east across the
 *     antimeridian), `legend` (`{ title, kind, items }` or null),
 *     `geographic` (x and y are longitude and latitude) and `skipped`
 *     (collars without usable coordinates).
 */
export function prepareCollarMap({ collars = [], crs, colorBy, colourMap, sizeBy, traces = [] } = {}) {
  let source;
  try {
    source = normaliseCrs(crs ?? GEOGRAPHIC, 'The collar map');
  } catch (error) {
    return { error: `The collar map can't read the coordinate system ${String(crs)}. Use an EPSG code such as EPSG:28350, or a proj4 definition.` };
  }
  const geographic = isGeographic(source);
  const candidates = [];
  collars.forEach((collar, row) => {
    if (collar && finitePair(coordinate(collar.x), coordinate(collar.y))) candidates.push({ collar, row });
  });
  const positions = transformPoints(source, GEOGRAPHIC, candidates.map(({ collar }) => [Number(collar.x), Number(collar.y)]));
  // Colours, sizes and the legend come from the collars that are drawn.
  const placed = candidates
    .map((candidate, index) => ({ ...candidate, position: positions[index] }))
    .filter(({ position }) => onEarth(position));
  if (!placed.length && crs == null && candidates.length) {
    return { error: 'These collar coordinates look like eastings and northings. Give their coordinate system as crs, for example EPSG:28350 for MGA zone 50.' };
  }
  if (!placed.length) {
    return { error: geographic
      ? 'None of the collars has a longitude and latitude on the map. If x and y are eastings and northings, give their coordinate system as crs.'
      : `None of the collars has coordinates that can be placed on the map in ${source}.` };
  }
  const rows = placed.map(({ collar }) => collar);
  const { colourOf, legend } = colouring(rows, colorBy, colourMap);
  const radiusOf = sizing(rows, sizeBy);
  const styleByHole = new Map();
  const longitudes = [];
  let south = Infinity;
  let north = -Infinity;
  const include = ([longitude, latitude]) => {
    longitudes.push(wrapLongitude(longitude));
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
  };
  const features = placed.map(({ collar, row, position }, index) => {
    const [colour, legendKey] = colourOf(collar);
    const holeId = String(collar.id);
    styleByHole.set(holeId, [colour, legendKey]);
    include(position);
    return {
      type: 'Feature',
      id: index,
      geometry: { type: 'Point', coordinates: position },
      properties: { holeId, row, colour, radius: radiusOf(collar), legendKey },
    };
  });
  const traceFeatures = [];
  (traces || []).forEach((trace) => {
    const holeId = String(trace?.holeId);
    const style = styleByHole.get(holeId);
    if (!style) return;
    const points = (trace.path || []).filter((point) => Array.isArray(point) && finitePair(coordinate(point[0]), coordinate(point[1])));
    const line = unwrapLine(transformPoints(source, GEOGRAPHIC, points.map((point) => [coordinate(point[0]), coordinate(point[1])]))
      .filter(onEarth));
    if (line.length < 2) return;
    traceFeatures.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: line },
      properties: { holeId, colour: style[0], legendKey: style[1] },
    });
    line.forEach(include);
  });
  const [west, east] = longitudeSpan(longitudes);
  return {
    error: null,
    collars: { type: 'FeatureCollection', features },
    traces: { type: 'FeatureCollection', features: traceFeatures },
    bounds: [[west, south], [east, north]],
    legend: legend ? legend() : null,
    geographic,
    skipped: collars.length - features.length,
  };
}
