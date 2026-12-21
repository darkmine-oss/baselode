/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create } from 'react-test-renderer';
import { featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';

// The registry the result view reads also holds the Plotly widgets.
vi.mock('plotly.js-dist-min', () => ({ default: { react: vi.fn(), purge: vi.fn(), Plots: { resize: vi.fn() } } }));

// MapLibre needs WebGL; this stand-in records what the widget asks of it.
const maps = [];
class FakeMap {
  constructor(options) {
    this.options = options;
    this.handlers = [];
    this.sources = {};
    this.layers = [];
    this.filters = {};
    this.scrollZoom = { enable: vi.fn(), disable: vi.fn() };
    this.canvas = { style: {} };
    this.fitBounds = vi.fn();
    this.remove = vi.fn();
    maps.push(this);
  }

  on(type, layerOrHandler, handler) {
    this.handlers.push(handler ? { type, layer: layerOrHandler, handler } : { type, layer: null, handler: layerOrHandler });
    return this;
  }

  fire(type, layer = null, event = {}) {
    this.handlers.filter((entry) => entry.type === type && entry.layer === layer)
      .forEach((entry) => entry.handler(event));
  }

  addSource(id, source) {
    const stored = { ...source };
    stored.setData = vi.fn((data) => { stored.data = data; });
    this.sources[id] = stored;
  }

  getSource(id) { return this.sources[id]; }

  // MapLibre leaves out a layer its style rules reject, so the stand-in
  // refuses it too.
  addLayer(layer) {
    const errors = validateStyleMin({
      version: 8,
      sources: { [layer.source]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
      layers: [layer],
    });
    if (errors.length) throw new Error(`Layer ${layer.id}: ${errors.map((error) => error.message).join('; ')}`);
    this.layers.push(layer);
  }

  getLayer(id) { return this.layers.find((layer) => layer.id === id); }

  setFilter(id, filter) { this.filters[id] = filter; }

  setPaintProperty(id, name, value) { this.getLayer(id).paint[name] = value; }

  setFeatureState() {}

  getStyle() { return typeof this.options.style === 'object' ? this.options.style : { sources: {} }; }

  getCanvas() { return this.canvas; }

  getContainer() { return { clientWidth: 400, clientHeight: 300 }; }

  project([x, y]) { return { x, y }; }

  // What is under the pointer: set by a test as rendered features.
  queryRenderedFeatures(point, { layers }) {
    return (this.hits || []).filter((hit) => layers.includes(hit.layer.id));
  }
}

import { BaselodeMapToolUI } from '../src/tool-ui/BaselodeMapToolUI.jsx';
import { parseBaselodeToolUiResult } from '../src/tool-ui/contractCore.js';
import { safeParseSerializableBaselodeMap } from '../src/tool-ui/schema.js';
import { describeBaselodeToolUiEvent } from '../src/tool-ui/events.js';
import { BaselodeToolUiResultView, checkWidgetProps } from '../src/tool-ui/resultView.jsx';
import { setBaselodeMapLibre } from '../src/tool-ui/maplibre.js';
import { prepareFeatureMap } from '../src/viz/featureMap.js';

// What the widget writes on its label canvas.
const context = {
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  measureText: (label) => ({ width: 6 * label.length }),
  strokeText: vi.fn(),
  fillText: vi.fn(),
};

const nodeMock = () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  clientWidth: 400,
  clientHeight: 300,
  width: 0,
  height: 0,
  getContext: () => context,
});

const point = (id, x, y, properties = {}) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [x, y] }, properties });

// MGA zone 50 is centred on 117° E; northing 10,000,000 m is the equator.
// Two collars, a trace and a tenement around them.
const DATA = {
  type: 'FeatureCollection',
  features: [
    point('H1', 500000, 10000000, { au: 0.2, type: 'RC' }),
    point('H2', 500100, 9999900, { au: 4.5, type: 'DD' }),
    { type: 'Feature', id: 'H2 trace', geometry: { type: 'LineString', coordinates: [[500100, 9999900], [500150, 9999850]] }, properties: { type: 'DD' } },
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[499900, 10000100], [500300, 10000100], [500300, 9999700], [499900, 9999700], [499900, 10000100]]] },
      properties: { tenement: 'E 01/1', type: 'tenement' },
    },
  ],
};

const text = (node) => (typeof node === 'string' ? node : (node.children || []).map(text).join(''));

// One module for every test: registering another makes mounted maps anew.
setBaselodeMapLibre({ Map: FakeMap });

beforeEach(() => {
  maps.length = 0;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), createTextNode: (value) => value });
});
afterEach(() => vi.unstubAllGlobals());

async function render(props = {}) {
  let renderer;
  await act(async () => {
    renderer = create(
      <BaselodeMapToolUI id="map" data={DATA} crs="EPSG:28350" {...props} />,
      { createNodeMock: nodeMock },
    );
  });
  const map = maps.at(-1);
  if (map) await act(async () => map.fire('style.load'));
  return { renderer, map };
}

const drawn = (map) => map.sources['baselode-features'].data.features;
// Whether a layer's current filter lets MapLibre draw a feature: the filter
// is evaluated as MapLibre does, on the feature as a vector tile holds it.
const TILE_TYPES = { Point: 1, MultiPoint: 1, LineString: 2, MultiLineString: 2, Polygon: 3, MultiPolygon: 3 };
const draws = (map, layer, feature) => featureFilter(map.filters[layer] ?? map.getLayer(layer).filter, `layers.${layer}.filter`)
  .filter({ zoom: 10 }, {
    type: TILE_TYPES[feature.geometry.type],
    properties: feature.properties,
    geometry: [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 0 }]],
  });
const LAYERS = ['baselode-fills', 'baselode-outlines', 'baselode-lines', 'baselode-line-hits', 'baselode-points'];
const legendButtons = (renderer) => renderer.root.findAll(
  (node) => node.type === 'button' && node.props['aria-pressed'] !== undefined,
);
// The rendered feature MapLibre would report for drawn feature *index*.
const hit = (map, index, layer) => ({ ...drawn(map)[index], layer: { id: layer } });

describe('map Tool UI', () => {
  it('draws points, lines and polygons at their longitude and latitude, fitted to all of them', async () => {
    const { map } = await render();
    const [first, , line, polygon] = drawn(map);
    expect(first.geometry.coordinates[0]).toBeCloseTo(117, 6);
    expect(first.geometry.coordinates[1]).toBeCloseTo(0, 6);
    expect(line.geometry.coordinates).toHaveLength(2);
    expect(polygon.geometry.type).toBe('Polygon');
    // The polygon reaches past the points, so the view does too.
    const [[west, south], [east, north]] = map.options.bounds;
    expect(west).toBeLessThan(first.geometry.coordinates[0]);
    expect(north).toBeGreaterThan(first.geometry.coordinates[1]);
    expect(east).toBeGreaterThan(west);
    expect(south).toBeLessThan(north);
  });

  it('colours every kind of feature by a property, with missing values in the no-value colour', async () => {
    const { renderer, map } = await render({ colorBy: 'au' });
    const [low, high, line, polygon] = drawn(map).map((feature) => feature.properties);
    expect(low.colour).not.toBe(high.colour);
    const labels = legendButtons(renderer).map((button) => text(button));
    expect(labels.at(-1)).toBe('No value');
    const noValue = legendButtons(renderer).at(-1).findByProps({ className: 'baselode-tool-strip-log__chip-swatch' });
    expect(line.colour).toBe(noValue.props.style.backgroundColor);
    expect(polygon.colour).toBe(noValue.props.style.backgroundColor);
  });

  it('gives uncoloured features the chosen colour, including those without a colorBy value', async () => {
    const { map } = await render({ color: '#e0457b' });
    expect(new Set(drawn(map).map((feature) => feature.properties.colour))).toEqual(new Set(['#e0457b']));
    const { renderer, map: graded } = await render({ colorBy: 'au', color: '#e0457b' });
    const [, , line, polygon] = drawn(graded).map((feature) => feature.properties);
    expect([line.colour, polygon.colour]).toEqual(['#e0457b', '#e0457b']);
    const noValue = legendButtons(renderer).at(-1).findByProps({ className: 'baselode-tool-strip-log__chip-swatch' });
    expect(noValue.props.style.backgroundColor).toBe('#e0457b');
  });

  it('hides a legend category from points, lines and polygons alike', async () => {
    const { renderer, map } = await render({ colorBy: 'type', colourMap: { DD: '#123456' } });
    expect(drawn(map)[1].properties.colour).toBe('#123456');
    const dd = legendButtons(renderer).find((button) => text(button) === 'DD');
    const [rc, ddPoint, ddLine] = drawn(map);
    const onSomeLayer = (feature) => LAYERS.some((layer) => draws(map, layer, feature));
    expect(onSomeLayer(ddPoint) && onSomeLayer(ddLine)).toBe(true);
    await act(async () => dd.props.onClick());
    expect(onSomeLayer(ddPoint)).toBe(false);
    expect(onSomeLayer(ddLine)).toBe(false);
    expect(onSomeLayer(rc)).toBe(true);
    // New colours for the same legend entries keep them hidden.
    await act(async () => renderer.update(
      <BaselodeMapToolUI id="map" data={DATA} crs="EPSG:28350" colorBy="type" colourMap={{ DD: '#654321' }} />,
    ));
    const [, recoloured] = drawn(map);
    expect(recoloured.properties.colour).toBe('#654321');
    expect(onSomeLayer(recoloured)).toBe(false);
  });

  it('leaves out lines and polygons that collapse in plan, such as a vertical trace', () => {
    const vertical = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[117, -31, 0], [117, -31, -100]] } };
    const prepared = prepareFeatureMap({ data: [vertical, point('A', 117.5, -31.5)] });
    expect(prepared.skipped).toBe(1);
    expect(prepared.features.features).toHaveLength(1);
    expect(prepared.bounds).toEqual([[117.5, -31.5], [117.5, -31.5]]);
  });

  it('reports the clicked feature, preferring a point over the polygon under it', async () => {
    const onFeatureClick = vi.fn();
    const { map } = await render({ onFeatureClick });
    map.hits = [hit(map, 3, 'baselode-fills'), hit(map, 1, 'baselode-points')];
    await act(async () => map.fire('click', null, { point: { x: 10, y: 20 }, lngLat: { lng: 117.001, lat: -0.001 } }));
    expect(onFeatureClick).toHaveBeenCalledWith({
      id: 'H2',
      label: 'H2',
      properties: { au: 4.5, type: 'DD' },
      geometryType: 'Point',
      longitude: 117.001,
      latitude: -0.001,
    });
    expect(describeBaselodeToolUiEvent({ type: 'feature-click', payload: onFeatureClick.mock.calls[0][0] }))
      .toBe('The user clicked H2 on the map.');

    // A polygon without an id reports its position in the data, named by labelBy.
    const { map: named } = await render({ onFeatureClick, labelBy: 'tenement' });
    named.hits = [hit(named, 3, 'baselode-fills')];
    await act(async () => named.fire('click', null, { point: { x: 1, y: 1 }, lngLat: { lng: 117, lat: 0 } }));
    expect(onFeatureClick.mock.calls.at(-1)[0]).toMatchObject({ id: 3, label: 'E 01/1', geometryType: 'Polygon' });
  });

  it('shows a hovered feature\'s values, with coordinates only for points', async () => {
    const { renderer, map } = await render({ colorBy: 'au' });
    const tooltip = () => renderer.root.findByProps({ role: 'tooltip' });
    map.hits = [hit(map, 0, 'baselode-points')];
    await act(async () => map.fire('mousemove', null, { point: { x: 5, y: 5 } }));
    expect(text(tooltip())).toContain('H1');
    expect(text(tooltip())).toContain('Easting');
    map.hits = [hit(map, 3, 'baselode-fills')];
    await act(async () => map.fire('mousemove', null, { point: { x: 50, y: 50 } }));
    expect(text(tooltip())).toContain('E 01/1');
    expect(text(tooltip())).not.toContain('Easting');
    map.hits = [];
    await act(async () => map.fire('mousemove', null, { point: { x: 90, y: 90 } }));
    expect(renderer.root.findAllByProps({ role: 'tooltip' })).toHaveLength(0);
  });

  it('names a feature by its id when its labelBy value is missing, and shows no tooltip with nothing to say', async () => {
    const onFeatureClick = vi.fn();
    const { renderer, map } = await render({ labelBy: 'tenement', onFeatureClick });
    map.hits = [hit(map, 0, 'baselode-points')];
    await act(async () => map.fire('click', null, { point: { x: 5, y: 5 }, lngLat: { lng: 117, lat: 0 } }));
    expect(text(renderer.root.findByProps({ role: 'tooltip' }))).toContain('H1');
    expect(onFeatureClick.mock.calls[0][0].label).toBe('H1');

    const bare = [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[121, -30], [121.1, -30]] } }];
    const { renderer: quiet, map: plain } = await render({ data: bare, crs: undefined });
    plain.hits = [hit(plain, 0, 'baselode-line-hits')];
    await act(async () => plain.fire('mousemove', null, { point: { x: 5, y: 5 } }));
    // The line is picked (the pointer shows it), but has nothing to show.
    expect(plain.canvas.style.cursor).toBe('pointer');
    expect(quiet.root.findAllByProps({ role: 'tooltip' })).toHaveLength(0);
  });

  it('puts the cursor back whenever the hover clears', async () => {
    const { map } = await render();
    map.hits = [hit(map, 0, 'baselode-points')];
    await act(async () => map.fire('mousemove', null, { point: { x: 5, y: 5 } }));
    expect(map.canvas.style.cursor).toBe('pointer');
    await act(async () => map.fire('movestart'));
    expect(map.canvas.style.cursor).toBe('');
  });

  it('labels each position of a MultiPoint that is in view', async () => {
    context.fillText.mockClear();
    // The fake map projects longitude and latitude straight to pixels.
    const scattered = [{ type: 'Feature', id: 'Group', geometry: { type: 'MultiPoint', coordinates: [[10, 20], [100, 20], [150, 60], [10, 85]] } }];
    await render({ data: scattered, crs: undefined, labels: true });
    // Labels are redrawn as the map settles; each redraw labels every position.
    const drawnAt = new Set(context.fillText.mock.calls.filter(([label]) => label === 'Group').map(([, , y]) => y));
    expect([...drawnAt].sort((a, b) => a - b)).toEqual([20, 60, 85]);
    const lefts = new Set(context.fillText.mock.calls.filter(([label]) => label === 'Group').map(([, x]) => Math.round(x / 10)));
    expect(lefts.size).toBe(3);
  });

  it('labels a few points, but not points that share a position', () => {
    const few = prepareFeatureMap({ data: DATA, crs: 'EPSG:28350', labelBy: 'type' });
    expect(few.features.features.map((feature) => feature.properties.label)).toEqual(['RC', 'DD', undefined, undefined]);
    expect(few.coincident).toBe(false);
    const stacked = prepareFeatureMap({ data: [point('A', 121.5, -30.7), point('B', 121.5, -30.7)] });
    expect(stacked.coincident).toBe(true);
  });

  it('draws smaller points with finer edges once points crowd the map', () => {
    const points = (count) => ({
      type: 'FeatureCollection',
      features: Array.from({ length: count }, (_, index) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [121 + index / 1e4, -30] }, properties: {},
      })),
    });
    const few = prepareFeatureMap({ data: points(2), crowdPoints: 2 }).features.features[0].properties;
    const many = prepareFeatureMap({ data: points(8), crowdPoints: 2 }).features.features[0].properties;
    expect(many.radius).toBeLessThan(few.radius);
    expect(many.edge).toBeLessThan(few.edge);
  });

  it('has no zoom buttons, and keeps tile credits folded until asked', async () => {
    const { renderer, map } = await render();
    const buttons = renderer.root.findAll((node) => node.type === 'button').map((button) => button.props['aria-label']);
    expect(buttons).not.toContain('Zoom in');
    expect(buttons).not.toContain('Zoom out');
    expect(Object.values(map.options.style.sources).map((source) => source.type)).toEqual(['raster']);
    const credits = () => renderer.root.find(
      (node) => node.type === 'div' && String(node.props.className).includes('__credits'),
    );
    expect(text(credits())).toBe('i');
    await act(async () => credits().findByType('button').props.onClick());
    expect(text(credits())).toContain('Esri');
    await act(async () => map.fire('dragstart', null, { originalEvent: {} }));
    expect(text(credits())).toBe('i');
  });

  it('draws no tiles without a basemap, and takes a host style and callback over the result', async () => {
    const { map } = await render({ basemap: 'none' });
    expect(map.options.style.sources).toEqual({});

    const payload = { id: 'm', data: DATA, crs: 'EPSG:28350', basemap: 'none' };
    await act(async () => {
      create(
        <BaselodeToolUiResultView kind="map" payload={payload} hostProps={{ basemap: 'https://tiles.example/style.json' }} />,
        { createNodeMock: nodeMock },
      );
    });
    expect(maps.at(-1).options.style).toBe('https://tiles.example/style.json');
    expect(() => checkWidgetProps({ maps: { basemap: 'none' } })).toThrow(/unknown/);

    // A host callback and the event handler both hear a click.
    const own = vi.fn();
    const onEvent = vi.fn();
    await act(async () => {
      create(
        <BaselodeToolUiResultView kind="map" payload={payload} hostProps={{ onFeatureClick: own }} eventProps={{ onFeatureClick: onEvent }} />,
        { createNodeMock: nodeMock },
      );
    });
    const hosted = maps.at(-1);
    await act(async () => hosted.fire('style.load'));
    hosted.hits = [hit(hosted, 0, 'baselode-points')];
    await act(async () => hosted.fire('click', null, { point: { x: 1, y: 1 }, lngLat: { lng: 117, lat: 0 } }));
    expect(own).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it('explains coordinates it cannot place instead of drawing a map', async () => {
    const { renderer } = await render({ crs: undefined });
    expect(maps).toHaveLength(0);
    expect(text(renderer.root.findByProps({ role: 'status' }))).toMatch(/coordinate system as crs/);

    const { renderer: unknown } = await render({ crs: 'EPSG:999999' });
    expect(text(unknown.root.findByProps({ role: 'status' }))).toMatch(/can't read the coordinate system/);
  });

  it('places geographic systems, crosses the antimeridian the short way and skips what it cannot place', () => {
    const gda94 = prepareFeatureMap({ data: [point('A', 121.5, -30.7)], crs: 'EPSG:4283' });
    expect(gda94.geographic).toBe(true);
    const fiji = prepareFeatureMap({
      data: [
        point('A', 179.999, -17),
        point('B', -179.999, -17.001),
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[179.999, -17], [-179.999, -17]] } },
      ],
    });
    const [[west], [east]] = fiji.bounds;
    expect(west).toBeCloseTo(179.999, 9);
    expect(east).toBeCloseTo(-179.999, 9);
    expect(fiji.features.features[2].geometry.coordinates[1][0]).toBeCloseTo(180.001, 6);
    // A missing or impossible position leaves that feature out rather than
    // placing it at 0 or rejecting the map.
    const gap = prepareFeatureMap({
      data: [
        point('A', 121.5, -30.7),
        point('B', null, -30.8),
        point('C', -999, -999),
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[121.5, -30.7], [121.6, 95]] } },
      ],
    });
    expect(gap.skipped).toBe(3);
    // Text that reads as a number stays a category.
    const zones = prepareFeatureMap({ data: [point('A', 121.5, -30.7, { zone: '01' }), point('B', 121.6, -30.7, { zone: '1' })], colorBy: 'zone' });
    expect(zones.legend.items.map((item) => item.label)).toEqual(['01', '1']);
  });

  it('ignores a hit on features drawn from data that has since changed', async () => {
    const onFeatureClick = vi.fn();
    const { renderer, map } = await render({ onFeatureClick });
    const stale = hit(map, 0, 'baselode-points');
    const moved = { ...DATA, features: [point('H9', 500000, 10000000, { au: 1 }), ...DATA.features.slice(1)] };
    await act(async () => renderer.update(
      <BaselodeMapToolUI id="map" data={moved} crs="EPSG:28350" onFeatureClick={onFeatureClick} />,
    ));
    // MapLibre has not redrawn yet: the rendered feature is the old one.
    map.hits = [stale];
    await act(async () => map.fire('click', null, { point: { x: 1, y: 1 }, lngLat: { lng: 117, lat: 0 } }));
    expect(onFeatureClick).not.toHaveBeenCalled();
    map.hits = [hit(map, 0, 'baselode-points')];
    await act(async () => map.fire('click', null, { point: { x: 1, y: 1 }, lngLat: { lng: 117, lat: 0 } }));
    expect(onFeatureClick).toHaveBeenCalledWith(expect.objectContaining({ id: 'H9' }));
  });

  it('keeps a ring closed across half-turn steps, and a hole inside a wide outer ring', () => {
    const square = [[-90, 10], [90, 10], [90, 20], [-90, 20], [-90, 10]];
    const [ring] = prepareFeatureMap({ data: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [square] } }] })
      .features.features[0].geometry.coordinates;
    expect(ring.at(-1)).toEqual(ring[0]);
    const wide = [[-120, -10], [0, -10], [150, -10], [150, 10], [0, 10], [-120, 10], [-120, -10]];
    const hole = [[110, -1], [112, -1], [112, 1], [110, -1]];
    const [, inner] = prepareFeatureMap({ data: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [wide, hole] } }] })
      .features.features[0].geometry.coordinates;
    expect(inner[0][0]).toBe(110);
  });

  it('closes a ring with half-turn steps and fits it the same, whichever position comes first', () => {
    const ring = [[90, 0], [-90, 0], [180, -10], [90, 0]];
    const rotated = [[-90, 0], [180, -10], [90, 0], [-90, 0]];
    const [first, second] = [ring, rotated].map((coordinates) => prepareFeatureMap({
      data: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [coordinates] } }],
    }));
    [first, second].forEach((prepared) => {
      const [outer] = prepared.features.features[0].geometry.coordinates;
      expect(outer.at(-1)).toEqual(outer[0]);
    });
    expect(second.bounds).toEqual(first.bounds);
    const [[west], [east]] = first.bounds;
    expect((east - west + 360) % 360).toBe(180);
  });

  it('names and colours by a feature\'s own values only', async () => {
    const plain = [{ type: 'Feature', id: 'P1', geometry: { type: 'Point', coordinates: [121, -30] }, properties: {} }];
    const prepared = prepareFeatureMap({ data: plain, labelBy: 'constructor', colorBy: 'constructor' });
    expect(prepared.features.features[0].properties.label).toBe('P1');
    expect(prepared.legend.items.map((item) => item.label)).toEqual(['No value']);
  });

  it('keeps a polygon\'s hole beside its outer ring across the antimeridian', () => {
    const shell = [[179.5, -17.5], [-179.5, -17.5], [-179.5, -16.5], [179.5, -16.5], [179.5, -17.5]];
    const hole = [[-179.9, -17.1], [-179.8, -17.1], [-179.8, -16.9], [-179.9, -17.1]];
    const prepared = prepareFeatureMap({ data: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [shell, hole] } }] });
    const [outer, inner] = prepared.features.features[0].geometry.coordinates;
    expect(outer[1][0]).toBeCloseTo(180.5, 6);
    inner.forEach(([longitude]) => expect(longitude).toBeGreaterThan(180));
  });

  it('counts each position of a MultiPoint as a point when crowding and labelling', () => {
    const positions = [[121.5, -30.7], [121.6, -30.7], [121.7, -30.7], [121.8, -30.7]];
    const multi = prepareFeatureMap({ data: [{ type: 'Feature', geometry: { type: 'MultiPoint', coordinates: positions } }], crowdPoints: 2 });
    const single = prepareFeatureMap({ data: positions.map(([x, y], at) => point(`P${at}`, x, y)), crowdPoints: 2 });
    expect(multi.points).toBe(4);
    expect(single.points).toBe(4);
    expect(multi.features.features[0].properties.radius).toBeCloseTo(single.features.features[0].properties.radius, 6);
    expect(multi.features.features[0].properties.edge).toBeLessThan(1);
  });

  it('draws in the colours and font the app set', async () => {
    // The card's computed style when an app sets --baselode-tool-* on an ancestor.
    const values = { '--_bt-ink': '#ede6da', '--_bt-panel': '#2e2927', '--_bt-map-point': '#c08a5b', '--_bt-map-edge': '#000000' };
    vi.stubGlobal('getComputedStyle', () => ({
      fontFamily: 'Georgia, serif',
      getPropertyValue: (name) => values[name] ?? '',
    }));
    const { map } = await render({ data: [point('A', 117, -31)], crs: undefined, labels: true });
    expect(drawn(map)[0].properties.colour).toBe('#c08a5b');
    expect(map.getLayer('baselode-points').paint['circle-stroke-color']).toEqual(['case', expect.anything(), '#2e2927', '#000000']);
    expect(context.fillStyle).toBe('#ede6da');
    expect(context.font).toContain('Georgia, serif');
  });

  it('draws polygon outlines under lines, whatever the order of the features', async () => {
    const { map } = await render({ data: [DATA.features[3], DATA.features[2]] });
    expect(map.layers.map((layer) => layer.id)).toEqual(LAYERS);
    const [polygon, line] = drawn(map);
    // Bottom to top: a polygon fills and outlines under the lines.
    expect(LAYERS.filter((layer) => draws(map, layer, polygon))).toEqual(['baselode-fills', 'baselode-outlines']);
    expect(LAYERS.filter((layer) => draws(map, layer, line))).toEqual(['baselode-lines', 'baselode-line-hits']);
    const point = { ...line, geometry: { type: 'Point' } };
    expect(LAYERS.filter((layer) => draws(map, layer, point))).toEqual(['baselode-points']);
  });

  it('reports a click on another world copy at its longitude within ±180°', async () => {
    const onFeatureClick = vi.fn();
    const { map } = await render({ onFeatureClick });
    map.hits = [hit(map, 0, 'baselode-points')];
    await act(async () => map.fire('click', null, { point: { x: 1, y: 1 }, lngLat: { lng: 180.5, lat: -17 } }));
    expect(onFeatureClick.mock.calls[0][0].longitude).toBeCloseTo(-179.5, 9);
  });

  it('fits a line to its own path, however far it reaches', () => {
    const wide = prepareFeatureMap({ data: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[-120, 0], [30, 5], [150, 10]] } }] });
    const [[west], [east]] = wide.bounds;
    expect([west, east]).toEqual([-120, 150]);
  });

  it('rejects a malformed polygon without throwing', () => {
    const bad = (coordinates) => ({
      id: 'm', data: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates } }] },
    });
    expect(safeParseSerializableBaselodeMap(bad([[]]))).toBeNull();
    expect(safeParseSerializableBaselodeMap(bad([[[117, -31], [118, -31], [118, -32], [117, -32]]]))).toBeNull();
  });

  it('rejects a result whose positions are not numbers', () => {
    const parsed = parseBaselodeToolUiResult('map', {
      id: 'm', data: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: ['east', 1] } }] },
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error.issues[0].path.slice(0, 3)).toEqual(['data', 'features', 0]);
  });
});
