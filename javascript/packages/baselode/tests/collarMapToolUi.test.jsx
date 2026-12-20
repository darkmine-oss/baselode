/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create } from 'react-test-renderer';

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
    this.sources[id] = { ...source, setData: vi.fn() };
  }

  getSource(id) { return this.sources[id]; }

  addLayer(layer) { this.layers.push(layer); }

  getLayer(id) { return this.layers.find((layer) => layer.id === id); }

  setFilter(id, filter) { this.filters[id] = filter; }

  setFeatureState() {}

  getStyle() { return typeof this.options.style === 'object' ? this.options.style : { sources: {} }; }

  getCanvas() { return this.canvas; }

  getContainer() { return { clientWidth: 400, clientHeight: 300 }; }

  project([x, y]) { return { x, y }; }
}

import { BaselodeCollarMapToolUI } from '../src/tool-ui/BaselodeCollarMapToolUI.jsx';
import { parseBaselodeToolUiResult } from '../src/tool-ui/contractCore.js';
import { describeBaselodeToolUiEvent } from '../src/tool-ui/events.js';
import { BaselodeToolUiResultView, checkWidgetProps } from '../src/tool-ui/resultView.jsx';
import { setBaselodeMapLibre } from '../src/tool-ui/maplibre.js';
import { prepareCollarMap } from '../src/viz/collarMap.js';

const nodeMock = () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  clientWidth: 400,
  clientHeight: 300,
  width: 0,
  height: 0,
  getContext: () => null,
});

// MGA zone 50 is centred on 117° E; northing 10,000,000 m is the equator.
const COLLARS = [
  { id: 'H1', x: 500000, y: 10000000, au: 0.2, type: 'RC' },
  { id: 'H2', x: 500100, y: 9999900, au: 4.5, type: 'DD' },
  { id: 'H3', x: 500200, y: 9999800, type: 'RC' },
];

const text = (node) => (typeof node === 'string' ? node : (node.children || []).map(text).join(''));

const CLICK_H2 = { features: [{ id: 1, properties: { holeId: 'H2', row: 1 } }], point: { x: 10, y: 20 } };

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
      <BaselodeCollarMapToolUI id="collars" collars={COLLARS} crs="EPSG:28350" {...props} />,
      { createNodeMock: nodeMock },
    );
  });
  const map = maps.at(-1);
  if (map) await act(async () => map.fire('style.load'));
  return { renderer, map };
}

const collarFeatures = (map) => map.sources['baselode-collars'].data.features;
const legendButtons = (renderer) => renderer.root.findAll(
  (node) => node.type === 'button' && node.props['aria-pressed'] !== undefined,
);

describe('collar map Tool UI', () => {
  it('places projected collars at their longitude and latitude and fits the map to them', async () => {
    const { map } = await render();
    const [first] = collarFeatures(map);
    expect(first.properties.holeId).toBe('H1');
    expect(first.geometry.coordinates[0]).toBeCloseTo(117, 6);
    expect(first.geometry.coordinates[1]).toBeCloseTo(0, 6);
    const [[west, south], [east, north]] = map.options.bounds;
    expect(west).toBeCloseTo(117, 6);
    expect(east).toBeGreaterThan(west);
    expect(south).toBeLessThan(north);
  });

  it('colours collars by grade, with missing grades in the no-value colour', async () => {
    const { renderer, map } = await render({ colorBy: 'au' });
    const [low, high, missing] = collarFeatures(map).map((feature) => feature.properties);
    expect(low.colour).not.toBe(high.colour);
    const labels = legendButtons(renderer).map((button) => text(button));
    expect(labels.at(-1)).toBe('No value');
    const noValue = legendButtons(renderer).at(-1).findByProps({ className: 'baselode-tool-strip-log__chip-swatch' });
    expect(missing.colour).toBe(noValue.props.style.backgroundColor);
  });

  it('applies a category colour map, and a legend toggle hides that category', async () => {
    const { renderer, map } = await render({ colorBy: 'type', colourMap: { RC: '#123456' } });
    expect(collarFeatures(map)[0].properties.colour).toBe('#123456');
    const rc = legendButtons(renderer).find((button) => text(button) === 'RC');
    await act(async () => rc.props.onClick());
    const filter = map.filters['baselode-collars'];
    expect(filter).toEqual(['!', ['in', ['get', 'legendKey'], ['literal', ['RC']]]]);
    expect(map.filters['baselode-traces']).toEqual(filter);
  });

  it('reports the clicked hole, which the toolkit describes for the model', async () => {
    const onHoleClick = vi.fn();
    const { map } = await render({ onHoleClick });
    await act(async () => map.fire('click', 'baselode-collars', CLICK_H2));
    expect(onHoleClick).toHaveBeenCalledWith({ holeId: 'H2', x: 500100, y: 9999900 });
    expect(describeBaselodeToolUiEvent({ type: 'hole-click', payload: onHoleClick.mock.calls[0][0] }))
      .toBe('The user clicked drillhole H2.');
  });

  it('draws satellite tiles by default, with credits that fold away once the user moves the map', async () => {
    const { renderer, map } = await render();
    expect(Object.values(map.options.style.sources).map((source) => source.type)).toEqual(['raster']);
    const credits = () => renderer.root.find(
      (node) => node.type === 'div' && String(node.props.className).includes('__credits'),
    );
    expect(text(credits())).toContain('Esri');
    await act(async () => map.fire('dragstart', null, { originalEvent: {} }));
    expect(text(credits())).toBe('i');
  });

  it('draws no tiles without a basemap, and takes a host style over the result', async () => {
    const { map } = await render({ basemap: 'none' });
    expect(map.options.style.sources).toEqual({});

    const payload = { id: 'c', collars: COLLARS, crs: 'EPSG:28350', basemap: 'none' };
    await act(async () => {
      create(
        <BaselodeToolUiResultView kind="collar-map" payload={payload} hostProps={{ basemap: 'https://tiles.example/style.json' }} />,
        { createNodeMock: nodeMock },
      );
    });
    expect(maps.at(-1).options.style).toBe('https://tiles.example/style.json');
    expect(() => checkWidgetProps({ 'collar-maps': { basemap: 'none' } })).toThrow(/unknown/);

    // A host callback and the event handler both hear a click.
    const own = vi.fn();
    const onEvent = vi.fn();
    await act(async () => {
      create(
        <BaselodeToolUiResultView kind="collar-map" payload={payload} hostProps={{ onHoleClick: own }} eventProps={{ onHoleClick: onEvent }} />,
        { createNodeMock: nodeMock },
      );
    });
    const hosted = maps.at(-1);
    await act(async () => hosted.fire('style.load'));
    await act(async () => hosted.fire('click', 'baselode-collars', CLICK_H2));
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

  it('places geographic systems, prospects across the antimeridian and only matching traces', () => {
    const gda94 = prepareCollarMap({ collars: [{ id: 'A', x: 121.5, y: -30.7 }], crs: 'EPSG:4283' });
    expect(gda94.geographic).toBe(true);
    const fiji = prepareCollarMap({
      collars: [{ id: 'A', x: 179.999, y: -17 }, { id: 'B', x: -179.999, y: -17.001 }],
      traces: [{ holeId: 'elsewhere', path: [[10, 10], [11, 11]] }, { holeId: 'A', path: [[179.999, -17], [-179.999, -17]] }],
    });
    const [[west], [east]] = fiji.bounds;
    expect(west).toBe(179.999);
    expect(east).toBe(-179.999);
    // Only A's trace, drawn across the meridian rather than around the world.
    expect(fiji.traces.features.map((feature) => feature.geometry.coordinates[1][0])).toEqual([180.001]);
    // A missing or impossible coordinate leaves the collar out rather than
    // placing it at 0 or rejecting the map.
    const gap = prepareCollarMap({
      collars: [{ id: 'A', x: 121.5, y: -30.7 }, { id: 'B', x: null, y: -30.8 }, { id: 'C', x: -999, y: -999 }],
    });
    expect(gap.skipped).toBe(2);
    // Text that reads as a number stays a category.
    const text = prepareCollarMap({ collars: [{ id: 'A', x: 121.5, y: -30.7, zone: '01' }, { id: 'B', x: 121.6, y: -30.7, zone: '1' }], colorBy: 'zone' });
    expect(text.legend.items.map((item) => item.label)).toEqual(['01', '1']);
  });

  it('rejects a result that repeats a collar id', () => {
    const parsed = parseBaselodeToolUiResult('collar-map', { id: 'c', collars: [COLLARS[0], COLLARS[0]] });
    expect(parsed.success).toBe(false);
    expect(parsed.error.issues[0].path).toEqual(['collars', 1, 'id']);
  });
});
