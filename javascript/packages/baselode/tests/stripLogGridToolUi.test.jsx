/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create } from 'react-test-renderer';
import Plotly from 'plotly.js-dist-min';
import { BaselodeStripLogGridToolUI } from '../src/tool-ui/BaselodeStripLogGridToolUI.jsx';
import { isBaselodeToolUiResultEmpty, parseBaselodeToolUiResult } from '../src/tool-ui/contractCore.js';

vi.mock('plotly.js-dist-min', () => ({
  default: {
    react: vi.fn((target, data, layout) => {
      target.data = data;
      target.layout = structuredClone(layout);
      return Promise.resolve();
    }),
    relayout: vi.fn(() => Promise.resolve()),
    purge: vi.fn(),
    downloadImage: vi.fn(() => Promise.resolve()),
    Icons: { camera: {} },
  },
}));

const holes = [
  {
    id: 'DH1',
    points: [
      { from: 0, to: 2, au: 0.1, cu: 120, lith: 'SH' },
      { from: 2, to: 4, au: 0.4, cu: 300, lith: 'BIF' },
    ],
  },
  {
    id: 'DH2',
    label: 'DH2 (east)',
    points: [
      { from: 0, to: 3, au: 0.9, cu: 50, lith: 'BIF' },
      { from: 3, to: 5, au: 0.2, cu: 80, lith: 'BAS' },
    ],
  },
];

const tracks = [
  { id: 'grade', property: 'au', chartType: 'bar' },
  { id: 'lith', property: 'lith', displayType: 'categorical', chartType: 'categorical' },
];

// Each plot target records its listeners, so a test can fire Plotly events.
function nodeMock() {
  const handlers = {};
  return {
    handlers,
    on: vi.fn((name, handler) => { handlers[name] = handler; }),
    removeAllListeners: vi.fn((name) => { delete handlers[name]; }),
    replaceChildren: vi.fn(),
  };
}

const text = (node) => node.children.map((child) => (typeof child === 'string' ? child : text(child))).join('');

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), createTextNode: (value) => value });
});
afterEach(() => vi.unstubAllGlobals());

async function mount(props = {}) {
  let renderer;
  await act(async () => {
    renderer = create(
      <BaselodeStripLogGridToolUI id="logs" holes={holes} tracks={tracks} {...props} />,
      { createNodeMock: nodeMock },
    );
  });
  return renderer;
}

// The latest draw of each plot target, in first-drawn order.
function latestDraws() {
  const latest = new Map();
  Plotly.react.mock.calls.forEach(([target, data, layout]) => latest.set(target, { target, data, layout }));
  return [...latest.values()];
}

describe('BaselodeStripLogGridToolUI', () => {
  it('draws every track for every hole, each from its own rows', async () => {
    const renderer = await mount();
    const sections = renderer.root.findAll((node) => node.type === 'section'
      && node.props.className === 'baselode-tool-strip-log-grid__hole');
    expect(sections.map((section) => section.props['aria-label'])).toEqual(['Hole DH1', 'Hole DH2 (east)']);

    const draws = latestDraws();
    expect(draws).toHaveLength(4);
    const auBars = draws.filter(({ data }) => data.some((trace) => trace.type === 'bar' && trace.orientation === 'h'
      && !trace.name?.match(/SH|BIF|BAS/)));
    expect(auBars.length).toBeGreaterThan(0);
    // DH2's grade track ends at 5 m; DH1's at 4 m.
    const deepest = draws.map(({ data }) => Math.max(...data.flatMap((trace) => (trace.customdata || [])
      .map((row) => (Array.isArray(row) ? Number(row[1]) : NaN))
      .filter(Number.isFinite))));
    expect(deepest.filter((depth) => depth === 5).length).toBeGreaterThan(0);
    expect(deepest.filter((depth) => depth === 4).length).toBeGreaterThan(0);
  });

  it('gives a category one colour in every hole and lists it once in the key', async () => {
    const renderer = await mount();
    const colours = latestDraws()
      .map(({ data }) => data.find((trace) => trace.name === 'BIF')?.marker?.color)
      .filter(Boolean);
    expect(colours).toHaveLength(2);
    expect(new Set(colours).size).toBe(1);

    const key = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__chip' }).map(text);
    expect(key.filter((label) => label === 'BIF')).toHaveLength(1);
    expect(key).toEqual(expect.arrayContaining(['SH', 'BIF', 'BAS']));
  });

  it('applies a track change to every hole', async () => {
    const onTrackChange = vi.fn();
    const renderer = await mount({ allowPropertySelection: true, onTrackChange });
    const pickers = renderer.root.findAll((node) => node.type === 'select' && node.props['aria-label'] === 'Property');
    expect(pickers).toHaveLength(4);
    await act(async () => {
      pickers[0].props.onChange({ target: { value: 'cu' } });
    });
    const after = renderer.root.findAll((node) => node.type === 'select' && node.props['aria-label'] === 'Property');
    expect(after.map((picker) => picker.props.value)).toEqual(['cu', 'lith', 'cu', 'lith']);
    expect(onTrackChange).toHaveBeenCalledTimes(1);
  });

  it('starts every hole on the depths of all the holes', async () => {
    await mount();
    for (const { layout } of latestDraws()) {
      expect(layout.yaxis.range).toEqual([5, 0]);
    }
  });

  it('zooms every hole together and names the hole zoomed', async () => {
    const onDepthRangeChange = vi.fn();
    await mount({ onDepthRangeChange });
    const [first] = latestDraws();
    await act(async () => {
      first.target.handlers.plotly_relayout({ 'yaxis.range[0]': 3, 'yaxis.range[1]': 1 });
    });
    expect(onDepthRangeChange).toHaveBeenCalledWith(expect.objectContaining({ holeId: 'DH1', depthRange: [1, 3] }));
    for (const { layout } of latestDraws()) {
      expect(layout.yaxis.range).toEqual([3, 1]);
    }
  });

  it('names the hole of a clicked interval', async () => {
    const onIntervalClick = vi.fn();
    await mount({ onIntervalClick });
    const dh2Grade = latestDraws()[2];
    dh2Grade.target.handlers.plotly_click({ points: [{ customdata: [0, 3], x: 0.9, pointIndex: 0 }] });
    expect(onIntervalClick).toHaveBeenCalledWith(expect.objectContaining({ holeId: 'DH2', from: 0, to: 3 }));
  });
});

describe('BaselodeStripLogGridToolUI multi-assay tracks', () => {
  it('draws the same assays in every hole, leaving out one a hole lacks', async () => {
    const assayHoles = [
      { id: 'A', points: [{ from: 0, to: 2, au: 0.1, cu: 1, zn: 5 }, { from: 2, to: 4, au: 0.2, cu: 2, zn: 6 }] },
      { id: 'B', points: [{ from: 0, to: 2, au: 0.3, zn: 7 }, { from: 2, to: 4, au: 0.4, zn: 8 }] },
    ];
    await act(async () => {
      create(
        <BaselodeStripLogGridToolUI
          id="assays"
          holes={assayHoles}
          tracks={[{ id: 'pair', property: 'au', chartType: 'two-curve', multiProps: ['au', 'cu'] }]}
        />,
        { createNodeMock: nodeMock },
      );
    });
    const names = latestDraws().map(({ data }) => data.map((trace) => trace.name).filter(Boolean));
    expect(names[0]).toEqual(expect.arrayContaining(['au', 'cu']));
    expect(names[1]).toContain('au');
    expect(names[1]).not.toContain('zn');
  });
});

describe('strip-log-grid results', () => {
  const result = { id: 'logs', holes, tracks };

  it('accepts several holes and rejects a repeated hole id', () => {
    expect(parseBaselodeToolUiResult('strip-log-grid', result).success).toBe(true);
    const repeated = parseBaselodeToolUiResult('strip-log-grid', { ...result, holes: [holes[0], holes[0]] });
    expect(repeated.success).toBe(false);
    expect(repeated.error.issues[0].path).toEqual(['holes', 1, 'id']);
  });

  it('counts as empty only when no hole has rows', () => {
    expect(isBaselodeToolUiResultEmpty('strip-log-grid', result)).toBe(false);
    expect(isBaselodeToolUiResultEmpty('strip-log-grid', { ...result, holes: [{ id: 'A', points: [] }] })).toBe(true);
  });
});
