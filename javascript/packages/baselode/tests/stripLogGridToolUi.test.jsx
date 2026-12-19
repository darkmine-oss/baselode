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

  it('gives a category one colour in every hole, with a legend under each plot', async () => {
    const renderer = await mount();
    const colours = latestDraws()
      .map(({ data }) => data.find((trace) => trace.name === 'BIF')?.marker?.color)
      .filter(Boolean);
    expect(colours).toHaveLength(2);
    expect(new Set(colours).size).toBe(1);

    expect(renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__key' })).toHaveLength(0);
    const holes = renderer.root.findAll((node) => node.type === 'section' && String(node.props['aria-label']).startsWith('Hole '));
    expect(holes).toHaveLength(2);
    const perHole = holes.map((hole) => hole.findAllByProps({ className: 'baselode-tool-strip-log__chips' }).length);
    expect(perHole.every((count) => count > 0)).toBe(true);
    const swatches = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__chip' })
      .filter((chip) => text(chip) === 'BIF')
      .map((chip) => chip.findByProps({ className: 'baselode-tool-strip-log__chip-swatch' }).props.style.backgroundColor);
    expect(swatches.length).toBeGreaterThanOrEqual(2);
    expect(new Set(swatches).size).toBe(1);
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

  it('puts a zoomed plot back on a fixed depth window the app did not change', async () => {
    await mount({ depthRange: [0, 5] });
    const [first] = latestDraws();
    const drawsBefore = Plotly.react.mock.calls.filter(([target]) => target === first.target).length;
    await act(async () => {
      first.target.handlers.plotly_relayout({ 'yaxis.range[0]': 3, 'yaxis.range[1]': 1 });
    });
    expect(Plotly.react.mock.calls.filter(([target]) => target === first.target).length).toBeGreaterThan(drawsBefore);
    for (const { layout } of latestDraws()) expect(layout.yaxis.range).toEqual([5, 0]);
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
    const [a, b] = latestDraws();
    expect(a.data.map((trace) => trace.name)).toEqual(expect.arrayContaining(['au', 'cu']));
    // Hole B has no Cu: it draws its Au (0.3, 0.4), never its Zn (7, 8).
    const drawnB = b.data.flatMap((trace) => trace.x || []);
    expect(drawnB).toEqual(expect.arrayContaining([0.3, 0.4]));
    expect(drawnB).not.toContain(7);
  });
});

describe('BaselodeStripLogGridToolUI depth window', () => {
  it('starts from the collar when every hole starts deeper', async () => {
    const deep = holes.map((hole) => ({ ...hole, points: hole.points.map((p) => ({ ...p, from: p.from + 10, to: p.to + 10 })) }));
    await act(async () => {
      create(<BaselodeStripLogGridToolUI id="logs" holes={deep} tracks={tracks} />, { createNodeMock: nodeMock });
    });
    for (const { layout } of latestDraws()) expect(layout.yaxis.range).toEqual([15, 0]);
  });

  it('moves to the depths of new holes', async () => {
    const renderer = await mount();
    const deeper = [{ id: 'DH9', points: [{ from: 100, to: 150, au: 1, cu: 1, lith: 'BIF' }] }];
    await act(async () => {
      renderer.update(<BaselodeStripLogGridToolUI id="logs" holes={deeper} tracks={tracks} />);
    });
    for (const { layout } of latestDraws().slice(-2)) expect(layout.yaxis.range).toEqual([150, 0]);
  });

  it('reports the initial window on autoscale when the parent controls the window', async () => {
    const onDepthRangeChange = vi.fn();
    await mount({ depthRange: [1, 3], defaultDepthRange: [0, 5], onDepthRangeChange });
    const [first] = latestDraws();
    await act(async () => {
      first.target.handlers.plotly_relayout({ 'yaxis.autorange': true });
    });
    expect(onDepthRangeChange).toHaveBeenLastCalledWith(expect.objectContaining({ depthRange: [0, 5] }));
  });

  it('puts every hole back on the shared window when one is autoscaled', async () => {
    await mount();
    const [first, second] = latestDraws();
    await act(async () => {
      first.target.handlers.plotly_relayout({ 'yaxis.range[0]': 3, 'yaxis.range[1]': 1 });
    });
    await act(async () => {
      second.target.handlers.plotly_relayout({ 'yaxis.autorange': true });
    });
    for (const { layout } of latestDraws()) expect(layout.yaxis.range).toEqual([5, 0]);
  });
});

describe('BaselodeStripLogGridToolUI holes with different data', () => {
  it('draws categories a hole records only at single depths as a point log', async () => {
    const mixed = [
      { id: 'A', points: [{ from: 0, to: 2, lith: 'SH' }, { from: 2, to: 4, lith: 'BIF' }] },
      { id: 'B', points: [{ depth: 1, lith: 'BIF' }, { depth: 3, lith: 'SH' }] },
    ];
    await act(async () => {
      create(
        <BaselodeStripLogGridToolUI id="mixed" holes={mixed} tracks={[{ id: 'lith', property: 'lith', chartType: 'categorical' }]} />,
        { createNodeMock: nodeMock },
      );
    });
    const [a, b] = latestDraws();
    expect(a.data.length).toBeGreaterThan(0);
    expect(b.data.some((trace) => trace.type === 'scatter' && trace.y?.length)).toBe(true);
  });

  it('keeps an assay ticked in a hole that lacks it', async () => {
    const assayHoles = [
      { id: 'A', points: [{ from: 0, to: 2, au: 0.1, cu: 1 }] },
      { id: 'B', points: [{ from: 0, to: 2, au: 0.3 }] },
    ];
    let renderer;
    await act(async () => {
      renderer = create(
        <BaselodeStripLogGridToolUI id="assays" holes={assayHoles} allowPropertySelection tracks={[{ id: 'm', property: 'au', chartType: 'multi-line', multiProps: ['au', 'cu'] }]} />,
        { createNodeMock: nodeMock },
      );
    });
    const menus = renderer.root.findAll((node) => node.props?.assays && Array.isArray(node.props.assays.selected));
    expect(menus.map((menu) => menu.props.assays.selected)).toEqual([['au', 'cu'], ['au', 'cu']]);
  });
});

describe('BaselodeStripLogGridToolUI holes missing assays', () => {
  async function draw(assayHoles, track) {
    await act(async () => {
      create(<BaselodeStripLogGridToolUI id="assays" holes={assayHoles} tracks={[track]} />, { createNodeMock: nodeMock });
    });
    return Plotly.react.mock.calls;
  }

  it('draws nothing in a hole with none of the chosen assays', async () => {
    const calls = await draw([
      { id: 'A', points: [{ from: 0, to: 2, au: 0.1, cu: 1, zn: 4 }] },
      { id: 'B', points: [{ from: 0, to: 2, au: 0.3 }] },
    ], { id: 'm', property: 'au', chartType: 'multi-line', multiProps: ['cu', 'zn'] });
    const names = calls.flatMap(([, data]) => data.map((trace) => trace.name));
    expect(new Set(calls.map(([target]) => target)).size).toBe(1);
    expect(names).not.toContain('au');
  });

  it('draws a lone two-curve assay as one curve on the same scale', async () => {
    const calls = await draw([
      { id: 'A', points: [{ from: 0, to: 2, au: 0.1, cu: 1 }] },
      { id: 'B', points: [{ from: 0, to: 2, cu: 3 }] },
    ], { id: 'pair', property: 'au', chartType: 'two-curve', multiProps: ['au', 'cu'], logScale: true });
    const [, lone] = latestDraws();
    expect(lone.layout.xaxis.type).toBe('log');
    expect(lone.data.flatMap((trace) => trace.x)).toContain(3);
    expect(calls.length).toBeGreaterThanOrEqual(2);
  });

  it('gives an assay the same colour in a hole missing another', async () => {
    await draw([
      { id: 'A', points: [{ from: 0, to: 2, ni: 1, co: 2 }] },
      { id: 'B', points: [{ from: 0, to: 2, co: 3 }] },
    ], { id: 'c', property: 'ni', chartType: 'composition', multiProps: ['ni', 'co'] });
    const [a, b] = latestDraws();
    const colourOf = (draw, name) => draw.data.find((trace) => trace.name === name)?.marker?.color;
    expect(colourOf(b, 'co')).toBe(colourOf(a, 'co'));
  });

  it('draws a lone two-curve assay as that curve: its colour, name and floored sentinels', async () => {
    await draw([
      { id: 'A', points: [{ from: 0, to: 2, au: 0.1, zz: 1 }, { from: 2, to: 4, au: 0.2, zz: 2 }] },
      { id: 'B', points: [{ from: 0, to: 2, zz: -2 }, { from: 2, to: 4, zz: 3 }] },
    ], { id: 'pair', property: 'au', chartType: 'two-curve', multiProps: ['au', 'zz'] });
    const [a, b] = latestDraws();
    const curve = (draw) => draw.data.find((trace) => trace.name === 'zz');
    expect(curve(b).line.color).toBe(curve(a).line.color);
    expect(Math.min(...curve(b).x)).toBe(0);
  });

  it('uses the shared extent when the result window is unusable', async () => {
    await act(async () => {
      create(<BaselodeStripLogGridToolUI id="logs" holes={holes} tracks={tracks} defaultDepthRange={[10, 10]} />, { createNodeMock: nodeMock });
    });
    for (const { layout } of latestDraws()) expect(layout.yaxis.range).toEqual([5, 0]);
  });

  it('colours by category in a hole without the column, as uncategorised', async () => {
    await draw([
      { id: 'A', points: [{ from: 0, to: 2, au: 0.1, zone: 'X' }, { from: 2, to: 4, au: 0.2 }] },
      { id: 'B', points: [{ from: 0, to: 2, au: 0.3 }] },
    ], { id: 'g', property: 'au', chartType: 'markers', colorBy: 'zone' });
    const [a, b] = latestDraws();
    const names = (draw) => draw.data.map((trace) => trace.name).filter(Boolean);
    const unmatched = names(a).find((name) => !['X'].includes(name));
    expect(unmatched).toBeDefined();
    expect(names(b)).toContain(unmatched);
  });

  it('shows a lone two-curve assay with a single sample', async () => {
    await draw([
      { id: 'A', points: [{ from: 0, to: 2, au: 0.1, cu: 1 }] },
      { id: 'B', points: [{ from: 0, to: 2, cu: 3 }] },
    ], { id: 'pair', property: 'au', chartType: 'two-curve', multiProps: ['au', 'cu'] });
    const [, lone] = latestDraws();
    expect(lone.data.some((trace) => String(trace.mode).includes('markers'))).toBe(true);
  });

  it('shares a window when every sample sits at one depth', async () => {
    await draw([
      { id: 'A', points: [{ depth: 50, lith: 'SH' }] },
      { id: 'B', points: [{ depth: 50, lith: 'BIF' }] },
    ], { id: 'lith', property: 'lith', chartType: 'point-log' });
    for (const { layout } of latestDraws()) expect(layout.yaxis.range).toEqual([50, 0]);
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
