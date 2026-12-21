/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Data for the map Tool UI: GeoJSON features in longitude and latitude,
// their colours, point sizes and labels, the legend, and the map style for a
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
const DEFAULT_COLOUR = '#b4c49c';
const NO_VALUE_COLOUR = '#94a3b8';
const NO_VALUE_KEY = '\u0000none';
const DEFAULT_RADIUS = 5;
const MIN_RADIUS = 4;
const MAX_RADIUS = 12;
const CROWD_POINTS = 500;
const MIN_CROWD_SCALE = 0.45;

/**
 * Basemaps the map can draw by name. Every tile service asks for a credit;
 * the map keeps it behind a small i button.
 */
export const BASELODE_MAP_BASEMAPS = Object.freeze({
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
export function mapStyle(basemap, background) {
  if (basemap && typeof basemap === 'object') return basemap;
  const name = basemap ?? 'satellite';
  if (name === 'none') return emptyStyle(background);
  const preset = BASELODE_MAP_BASEMAPS[name];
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

// A property the feature has itself: a name such as `constructor` must not
// read what every object inherits.
function own(properties, key) {
  return properties && Object.hasOwn(properties, key) ? properties[key] : undefined;
}

function present(value) {
  return value != null && !(typeof value === 'string' && value.trim() === '');
}

function isNumericColumn(rows, column) {
  let any = false;
  for (const row of rows) {
    const value = own(row, column);
    if (!present(value)) continue;
    // Text stays text, even when it reads as a number ("01" and "1").
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    any = true;
  }
  return any;
}

// Colour per feature (from its properties), and the legend that explains
// it. `color`, when given, colours features without a colorBy value too;
// otherwise *defaults* gives { point, noValue } colours.
function colouring(collars, colorBy, colourMap, color, defaults) {
  if (!colorBy) {
    return { colourOf: () => [color || defaults.point, null], legend: null };
  }
  const missingColour = color || defaults.noValue;
  const noValue = { key: NO_VALUE_KEY, label: 'No value', color: missingColour };
  if (isNumericColumn(collars, colorBy) && !colourMap) {
    const scale = buildEqualRangeColorScale(
      collars.map((collar) => asNumeric(own(collar, colorBy))).filter((value) => value != null),
      ASSAY_COLOR_PALETTE_10,
    );
    // Bins sharing one value range (all features equal) show once.
    const items = [];
    const used = new Set();
    let missing = false;
    const colourOf = (collar) => {
      const value = asNumeric(own(collar, colorBy));
      const index = value == null ? -1 : getEqualRangeBinIndex(value, scale);
      if (index < 0) {
        missing = true;
        return [missingColour, NO_VALUE_KEY];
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
    const value = own(collar, colorBy);
    if (!present(value)) {
      missing = true;
      return [missingColour, NO_VALUE_KEY];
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

// Radius in pixels per point: area grows with the value.
function sizing(collars, sizeBy) {
  if (!sizeBy) return () => DEFAULT_RADIUS;
  const values = collars.map((collar) => asNumeric(own(collar, sizeBy))).filter((value) => value != null);
  if (!values.length) return () => DEFAULT_RADIUS;
  let low = Infinity;
  let high = -Infinity;
  values.forEach((value) => {
    if (value < low) low = value;
    if (value > high) high = value;
  });
  return (collar) => {
    const value = asNumeric(own(collar, sizeBy));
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

/**
 * A longitude in [-180, 180].
 *
 * Parameters
 * ----------
 * longitude : number
 *
 * Returns
 * -------
 * number
 */
export function wrapLongitude(longitude) {
  if (longitude >= -180 && longitude <= 180) return longitude;
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

// Each vertex moved by whole turns to sit next to the one before, so a
// line across the antimeridian is drawn short, not around the world.
// Each position moved by whole turns of longitude to the copy nearest the
// one before it. A step of exactly half a turn has two nearest copies:
// `tie` says which to take, 0 (as given), 1 (east) or -1 (west).
function unwrapLine(line, tie = 0) {
  const out = [];
  line.forEach(([longitude, latitude]) => {
    const previous = out[out.length - 1];
    if (!previous) {
      out.push([longitude, latitude]);
      return;
    }
    const step = previous[0] - longitude;
    let next = longitude + 360 * Math.round(step / 360);
    if (Math.abs(previous[0] - next) === 180) {
      next = tie === 0 ? longitude + 360 * (Math.abs(step) <= 180 ? 0 : Math.round(step / 360)) : previous[0] + 180 * tie;
    }
    out.push([next, latitude]);
  });
  return out;
}

// A closed ring unwrapped so it still closes, whichever of its positions
// comes first: half-turn steps are settled for the whole ring, trying
// each way until the ring closes.
function unwrapRing(ring) {
  const closed = (candidate) => candidate[0][0] === candidate[candidate.length - 1][0];
  if (!closed(ring)) return unwrapLine(ring);
  for (const tie of [0, 1, -1]) {
    const candidate = unwrapLine(ring, tie);
    if (closed(candidate)) return candidate;
  }
  return unwrapLine(ring);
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

// [west, east] of the shortest stretch of longitude covering every piece,
// each `[start, length]` eastwards: west > east when it crosses the
// antimeridian, as MapLibre reads bounds.
function longitudeSpan(pieces) {
  if (pieces.some(([, length]) => length >= 360)) return [-180, 180];
  const merged = [];
  pieces
    .map(([start, length]) => [wrapLongitude(start), length])
    .sort((a, b) => a[0] - b[0])
    .forEach(([start, length]) => {
      const last = merged[merged.length - 1];
      if (last && start <= last[1]) last[1] = Math.max(last[1], start + length);
      else merged.push([start, start + length]);
    });
  // The last stretch may run on round past the first ones.
  while (merged.length > 1 && merged[merged.length - 1][1] >= merged[0][0] + 360) {
    const first = merged.shift();
    const last = merged[merged.length - 1];
    last[1] = Math.max(last[1], first[1] + 360);
  }
  let gap = -Infinity;
  let west = -180;
  let east = 180;
  merged.forEach(([, end], index) => {
    const following = merged[(index + 1) % merged.length][0];
    const next = index + 1 < merged.length ? following : following + 360;
    if (next - end > gap) {
      gap = next - end;
      west = following;
      east = wrapLongitude(end);
    }
  });
  return gap > 0 ? [west, east] : [-180, 180];
}

// The connected pieces of a geometry (unwrapped, as drawn), each as
// [start, length] of the longitudes it covers.
function longitudePieces(geometry) {
  const { type, coordinates } = geometry;
  const groups = type === 'Point' ? [[coordinates]]
    : type === 'MultiPoint' ? coordinates.map((position) => [position])
      : type === 'LineString' ? [coordinates]
        : type === 'MultiLineString' ? coordinates
          : type === 'Polygon' ? [coordinates.flat()]
            : coordinates.map((polygon) => polygon.flat());
  return groups.map((positions) => {
    let low = Infinity;
    let high = -Infinity;
    positions.forEach(([longitude]) => {
      low = Math.min(low, longitude);
      high = Math.max(high, longitude);
    });
    return [low, high - low];
  });
}

const POINT_TYPES = new Set(['Point', 'MultiPoint']);
const SUPPORTED = new Set(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']);
// How deep the positions sit in each geometry's coordinates.
const DEPTH = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 };

// Every position of a geometry, in order, or null when one is unusable.
function positionsOf(geometry) {
  const depth = DEPTH[geometry?.type];
  if (depth === undefined) return null;
  const out = [];
  const walk = (node, level) => {
    if (!Array.isArray(node)) return false;
    if (level === 0) {
      const x = coordinate(node[0]);
      const y = coordinate(node[1]);
      if (!finitePair(x, y)) return false;
      out.push([x, y]);
      return true;
    }
    if (!node.length) return false;
    return node.every((child) => walk(child, level - 1));
  };
  return walk(geometry.coordinates, depth) ? out : null;
}

function longitudeMiddle(ring) {
  let low = Infinity;
  let high = -Infinity;
  ring.forEach(([longitude]) => {
    low = Math.min(low, longitude);
    high = Math.max(high, longitude);
  });
  return (low + high) / 2;
}

// A hole moved by whole turns of longitude to sit within its outer ring's
// stretch of longitude.
function besideRing(ring, exterior) {
  const turns = Math.round((longitudeMiddle(exterior) - longitudeMiddle(ring)) / 360);
  return turns ? ring.map(([longitude, latitude]) => [longitude + 360 * turns, latitude]) : ring;
}

// The geometry again with converted positions taken in order; lines and
// rings are unwrapped so they cross the antimeridian the short way, and a
// polygon's holes stay beside its outer ring.
function rebuild(geometry, positions) {
  let next = 0;
  const polygon = geometry.type === 'Polygon' || geometry.type === 'MultiPolygon';
  const build = (node, level) => {
    if (level === 0) return positions[next++];
    const children = node.map((child) => build(child, level - 1));
    if (level === 1 && geometry.type !== 'MultiPoint') return polygon ? unwrapRing(children) : unwrapLine(children);
    if (level === 2 && polygon) return children.map((ring, at) => (at ? besideRing(ring, children[0]) : ring));
    return children;
  };
  return { type: geometry.type, coordinates: build(geometry.coordinates, DEPTH[geometry.type]) };
}

// Each prepared map's features carry its revision, so a hit on features
// drawn from older data is told apart from the data now sent.
let revisions = 0;

function propertiesOf(feature) {
  const properties = feature?.properties;
  return properties && typeof properties === 'object' && !Array.isArray(properties) ? properties : {};
}

function labelText(value) {
  if (value == null || typeof value === 'object') return null;
  const text = String(value).trim();
  return text || null;
}

/**
 * What a feature is called: its `labelBy` property, or its id when that is
 * missing or blank.
 *
 * Parameters
 * ----------
 * feature : object
 *     A GeoJSON feature.
 * labelBy : string | undefined
 *
 * Returns
 * -------
 * string | null
 */
export function featureName(feature, labelBy) {
  return (labelBy ? labelText(own(propertiesOf(feature), labelBy)) : null) ?? labelText(feature?.id);
}

/**
 * GeoJSON features ready to draw, or the reason they cannot be.
 *
 * Parameters
 * ----------
 * options : object
 *     `data` (a GeoJSON FeatureCollection, or an array of features, of
 *     points, lines and polygons), `crs` of their coordinates (default
 *     EPSG:4326, longitude and latitude), `colorBy` and `colourMap` (a
 *     property to colour every feature by), `color` (the colour of features
 *     not coloured by a property), `sizeBy` (a numeric property to size
 *     points by), `labelBy` (the property that names each feature;
 *     default its id), `crowdPoints` (points drawn at full size before
 *     they shrink; default 500), `defaultColour` (features when there is
 *     neither `colorBy` nor `color`; default #b4c49c) and `noValueColour`
 *     (features without a `colorBy` value; default #94a3b8).
 *
 * Returns
 * -------
 * object
 *     `{ error }` when nothing can be drawn; otherwise `features`, a GeoJSON
 *     FeatureCollection in longitude and latitude whose features carry
 *     `index` (position in the input), `rev` (the revision), `colour`,
 *     `legendKey`, and for points `radius`, `edge` and `label`; `bounds` `[[west, south], [east, north]]` (west >
 *     east across the antimeridian); `legend` (`{ title, kind, items }` or
 *     null); `geographic` (the input is longitude and latitude); `points`
 *     (points drawn, a MultiPoint's positions each counted); `coincident`
 *     (two points share a position); `skipped` (features with a position
 *     that cannot be placed, or lines and polygons that collapse in plan:
 *     a line without two distinct positions, a ring without three);
 *     `revision`, a number new to each call; and
 *     `inputs`, the input features that `index` refers to.
 */
// Whether a geometry has nothing to draw in plan: a line without two
// distinct x, y positions or a ring without three (such as a vertical
// drillhole trace), as Python's map builder leaves out too.
function collapsesInPlan({ type, coordinates }) {
  const distinct = (line) => new Set(line.map(([x, y]) => `${x},${y}`)).size;
  const rings = (polygon) => polygon.some((ring) => distinct(ring) < 3);
  if (type === 'LineString') return distinct(coordinates) < 2;
  if (type === 'MultiLineString') return coordinates.some((line) => distinct(line) < 2);
  if (type === 'Polygon') return rings(coordinates);
  if (type === 'MultiPolygon') return coordinates.some(rings);
  return false;
}

export function prepareFeatureMap({
  data, crs, colorBy, colourMap, color, sizeBy, labelBy, crowdPoints = CROWD_POINTS,
  defaultColour = DEFAULT_COLOUR, noValueColour = NO_VALUE_COLOUR,
} = {}) {
  const input = Array.isArray(data) ? data : (Array.isArray(data?.features) ? data.features : []);
  if (!input.length) return { error: 'There is nothing to show on the map.' };
  let source;
  try {
    source = normaliseCrs(crs ?? GEOGRAPHIC, 'The map');
  } catch (error) {
    return { error: `The map can't read the coordinate system ${String(crs)}. Use an EPSG code such as EPSG:28350, or a proj4 definition.` };
  }
  const geographic = isGeographic(source);
  // Every position of every usable feature, converted in one pass.
  const candidates = [];
  const flat = [];
  input.forEach((feature, index) => {
    const geometry = feature?.geometry;
    if (!SUPPORTED.has(geometry?.type)) return;
    const positions = positionsOf(geometry);
    if (!positions || collapsesInPlan(geometry)) return;
    candidates.push({ feature, index, start: flat.length, count: positions.length });
    positions.forEach((position) => flat.push(position));
  });
  const converted = transformPoints(source, GEOGRAPHIC, flat);
  // Colours, sizes and the legend come from the features that are drawn.
  const placed = candidates.filter(({ start, count }) => {
    for (let at = start; at < start + count; at += 1) if (!onEarth(converted[at])) return false;
    return true;
  });
  if (!placed.length && crs == null && candidates.length) {
    return { error: 'These coordinates look like eastings and northings. Give their coordinate system as crs, for example EPSG:28350 for MGA zone 50.' };
  }
  if (!placed.length) {
    return { error: geographic
      ? 'Nothing has a longitude and latitude on the map. If the coordinates are eastings and northings, give their coordinate system as crs.'
      : `Nothing has coordinates that can be placed on the map in ${source}.` };
  }
  const rows = placed.map(({ feature }) => propertiesOf(feature));
  const { colourOf, legend } = colouring(rows, colorBy, colourMap, color,
    { point: defaultColour, noValue: noValueColour });
  const pointFeatures = placed.filter(({ feature }) => POINT_TYPES.has(feature.geometry.type));
  const radiusOf = sizing(pointFeatures.map(({ feature }) => propertiesOf(feature)), sizeBy);
  // Points drawn: a MultiPoint draws one per position.
  const pointCount = pointFeatures.reduce((sum, { count }) => sum + count, 0);
  // Crowded maps draw smaller points with finer edges, so thousands of
  // points stay apart: full size up to 500 points, down to 45% by 2,500.
  const crowding = pointCount <= crowdPoints ? 1 : Math.max(MIN_CROWD_SCALE, Math.sqrt(crowdPoints / pointCount));
  revisions += 1;
  const revision = revisions;
  const pieces = [];
  let south = Infinity;
  let north = -Infinity;
  const include = ([, latitude]) => {
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
  };
  const seen = new Set();
  let coincident = false;
  const features = placed.map(({ feature, index, start, count }, drawn) => {
    const properties = propertiesOf(feature);
    const positions = converted.slice(start, start + count);
    positions.forEach(include);
    const [colour, legendKey] = colourOf(properties);
    const point = POINT_TYPES.has(feature.geometry.type);
    const out = { index, rev: revision, colour, legendKey };
    if (point) {
      out.radius = radiusOf(properties) * crowding;
      out.edge = crowding;
      out.label = featureName(feature, labelBy);
      positions.forEach(([longitude, latitude]) => {
        const key = `${longitude},${latitude}`;
        if (seen.has(key)) coincident = true;
        seen.add(key);
      });
    }
    const geometry = rebuild(feature.geometry, positions);
    longitudePieces(geometry).forEach((piece) => pieces.push(piece));
    return { type: 'Feature', id: drawn, geometry, properties: out };
  });
  const [west, east] = longitudeSpan(pieces);
  return {
    error: null,
    features: { type: 'FeatureCollection', features },
    bounds: [[west, south], [east, north]],
    legend: legend ? legend() : null,
    geographic,
    points: pointCount,
    revision,
    inputs: input,
    coincident,
    skipped: input.length - features.length,
  };
}
