/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create } from 'react-test-renderer';
import Plotly from 'plotly.js-dist-min';
import { BaselodeStripLogToolUI } from '../src/tool-ui/BaselodeStripLogToolUI.jsx';
import { SerializableBaselodeStripLogSchema } from '../src/tool-ui/schema.js';
import {
  buildSharedCategoryColours,
  categoriesByDepth,
  legendColumnForTrack,
  mergeCategoryLegends,
  seriesLegendItems,
} from '../src/tool-ui/stripLogLegend.js';
import { buildIntervalPoints, buildPlotConfig, CATEGORY_PALETTE, numericChartUsesColorBy } from '../src/viz/drillholeViz.js';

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

const hole = {
  id: 'DH1',
  points: [
    { from: 4, to: 6, au: 0.2, cu: 90, lith: 'BIF', alt: 'SER' },
    { from: 0, to: 2, au: 0.1, cu: 120, lith: 'SH', alt: 'CHL' },
    { from: 2, to: 4, au: 0.4, cu: 300, lith: 'BIF', alt: 'nan' },
  ],
};

function nodeMock() {
  return { on: vi.fn(), removeAllListeners: vi.fn(), replaceChildren: vi.fn() };
}

const text = (node) => node.children.map((child) => (typeof child === 'string' ? child : text(child))).join('');

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

async function mount(props) {
  let renderer;
  await act(async () => {
    renderer = create(<BaselodeStripLogToolUI hole={hole} {...props} />, { createNodeMock: nodeMock });
  });
  return renderer;
}

// Colour of the trace named `name` in each Plotly draw, latest draw per target.
function drawnColours(name) {
  const latest = new Map();
  Plotly.react.mock.calls.forEach(([target, data]) => latest.set(target, data));
  return [...latest.values()].map((data) => data.find((trace) => trace.name === name)?.marker?.color);
}

const toggles = (root) => root.findAll((node) => node.type === 'button'
  && String(node.props.className || '').startsWith('baselode-tool-strip-log__chip-toggle'));
const chipLabels = (list) => list.findAllByProps({ className: 'baselode-tool-strip-log__chip' }).map(text);

const tracks = [
  { id: 'grade', property: 'au', chartType: 'bar', colorBy: 'lith' },
  { id: 'lith', property: 'lith', displayType: 'categorical', chartType: 'categorical' },
];

describe('strip-log shared category colours', () => {
  it('lists a column\'s categories by first depth, without missing words', () => {
    expect(categoriesByDepth(hole, 'lith')).toEqual(['SH', 'BIF']);
    expect(categoriesByDepth(hole, 'alt')).toEqual(['CHL', 'SER']);
    expect(categoriesByDepth(hole, 'alt')).toBe(categoriesByDepth(hole, 'alt'));
  });

  it('finds the column a track takes its categories from', () => {
    const cols = ['lith', 'alt'];
    expect(legendColumnForTrack(tracks[0], cols)).toBe('lith');
    expect(legendColumnForTrack(tracks[1], cols)).toBe('lith');
    expect(legendColumnForTrack({ property: 'au', chartType: 'markers+line' }, cols)).toBeNull();
    expect(legendColumnForTrack({ property: 'au', chartType: 'multi-line', colorBy: 'lith' }, cols)).toBeNull();
    expect(legendColumnForTrack({ property: 'au', chartType: 'bar', colorBy: 'missing' }, cols)).toBeNull();
  });

  it('draws no category key for charts that ignore colour-by', () => {
    const cols = ['lith'];
    expect(numericChartUsesColorBy('heat-strip')).toBe(false);
    expect(numericChartUsesColorBy('line', { stepped: true })).toBe(false);
    expect(numericChartUsesColorBy('markers', { graded: true })).toBe(false);
    expect(numericChartUsesColorBy('bar', { stepped: true })).toBe(true);
    for (const track of [
      { property: 'au', chartType: 'heat-strip', colorBy: 'lith' },
      { property: 'au', chartType: 'line', fillArea: true, colorBy: 'lith' },
      { property: 'au', chartType: 'step-line', colorBy: 'lith' },
    ]) expect(legendColumnForTrack(track, cols)).toBeNull();
    expect(legendColumnForTrack({ property: 'au', chartType: 'line', colorBy: 'lith' }, cols)).toBe('lith');
  });

  it('merges drawn legends per column in the shared order, extras last', () => {
    const shared = buildSharedCategoryColours(hole, tracks, ['lith']);
    const grey = { label: 'Uncategorised', color: '#999999' };
    const [sh, bif] = shared.get('lith').items;
    expect(mergeCategoryLegends([
      { column: 'lith', items: [bif, grey] },
      null,
      { column: 'lith', items: [sh, bif] },
    ], shared)).toEqual([{ column: 'lith', items: [sh, bif, grey] }]);
    // A no-data entry named like a category keeps its own swatch, after the categories.
    const greySh = { label: 'SH', color: '#999999' };
    expect(mergeCategoryLegends([{ column: 'lith', items: [greySh, bif, sh] }], shared)[0].items)
      .toEqual([sh, bif, greySh]);
  });

  it('gives each category one palette colour, and a track colour map wins', () => {
    const plain = buildSharedCategoryColours(hole, tracks, ['lith']).get('lith');
    expect(plain.items).toEqual([
      { label: 'SH', color: CATEGORY_PALETTE[0] },
      { label: 'BIF', color: CATEGORY_PALETTE[1] },
    ]);
    const mapped = buildSharedCategoryColours(hole, [tracks[0], { ...tracks[1], colourMap: { bif: '#123456' } }], ['lith']);
    expect(mapped.get('lith').colourMap).toEqual({ SH: CATEGORY_PALETTE[0], BIF: '#123456' });
  });

  it('reads series legend entries from the traces Plotly would list', () => {
    expect(seriesLegendItems([
      { name: 'Au', line: { color: '#ffd700' } },
      { name: 'Au', line: { color: '#000000' } },
      { name: 'hidden', showlegend: false, line: { color: '#111111' } },
      { name: 'Cu', marker: { color: ['#a', '#b'] }, fillcolor: '#b87333' },
    ])).toEqual([
      { label: 'Au', color: '#ffd700' },
      { label: 'Au', color: '#000000' },
      { label: 'Cu', color: '#b87333' },
    ]);
    expect(seriesLegendItems([{ name: 'Au', line: { color: '#ffd700' } }, { name: 'Au', line: { color: '#ffd700' } }]))
      .toHaveLength(1);
    expect(seriesLegendItems([{ name: 'SH', showlegend: false, marker: { color: '#123' } }], { includeHidden: true }))
      .toEqual([{ label: 'SH', color: '#123' }]);
  });
});

describe('strip-log Tool UI legends', () => {
  it('colours a category the same in a colour-by chart and a category track', async () => {
    await mount({ tracks });
    const bif = drawnColours('BIF');
    expect(bif).toHaveLength(2);
    expect(bif[0]).toBe(bif[1]);
    const sh = drawnColours('SH');
    expect(sh[0]).toBe(sh[1]);
    expect(sh[0]).not.toBe(bif[0]);
  });

  it('turns off Plotly\'s own legends', async () => {
    await mount({ tracks: [...tracks, { id: 'm', property: 'au', chartType: 'multi-line', multiProps: ['au', 'cu'] }] });
    expect(Plotly.react.mock.calls.length).toBeGreaterThanOrEqual(3);
    Plotly.react.mock.calls.forEach(([, , layout]) => expect(layout.showlegend).toBe(false));
  });

  it('shows one key for the strip log, above the tracks', async () => {
    const renderer = await mount({ tracks });
    const keys = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__key' });
    expect(keys).toHaveLength(1);
    const lists = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__chips' });
    expect(lists).toHaveLength(1);
    expect(chipLabels(lists[0])).toEqual(['SH', 'BIF']);
    expect(text(lists[0].findByProps({ className: 'baselode-tool-strip-log__chips-title' }))).toBe('lith');
  });

  it('shows one key group per column, and keeps assay legends with their track', async () => {
    const renderer = await mount({
      tracks: [
        ...tracks,
        { id: 'alt', property: 'alt', displayType: 'categorical', chartType: 'categorical' },
        { id: 'm', property: 'au', chartType: 'multi-line', multiProps: ['au', 'cu'] },
      ],
    });
    const key = renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' });
    const groups = key.findAllByProps({ className: 'baselode-tool-strip-log__chips' });
    expect(groups.map((group) => text(group.findByProps({ className: 'baselode-tool-strip-log__chips-title' }))))
      .toEqual(['lith', 'alt']);
    expect(groups.map(chipLabels)).toEqual([['SH', 'BIF'], ['CHL', 'SER']]);
    const trackLists = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__legend' })
      .flatMap((legend) => legend.findAllByProps({ className: 'baselode-tool-strip-log__chips' }));
    expect(trackLists).toHaveLength(1);
    expect(chipLabels(trackLists[0])).toEqual(['au', 'cu']);
  });

  it('lists uncategorised points and only the categories a colour-by chart drew', async () => {
    const gappy = {
      id: 'DH2',
      points: [
        { from: 0, to: 2, au: 0.1, lith: 'SH' },
        { from: 2, to: 4, au: 0.4, lith: '' },
        { from: 10, to: 12, lith: 'BIF' },
      ],
    };
    let renderer;
    await act(async () => {
      renderer = create(
        <BaselodeStripLogToolUI hole={gappy} tracks={[tracks[0]]} />,
        { createNodeMock: nodeMock },
      );
    });
    const key = renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' });
    expect(chipLabels(key)).toEqual(['SH', 'Uncategorised']);
  });

  it('keeps a same-named category and no-data runs apart on a colour-by line', async () => {
    const named = {
      id: 'DH4',
      points: [
        { from: 0, to: 2, au: 0.1, lith: 'Uncategorised' },
        { from: 2, to: 4, au: 0.4, lith: '' },
        { from: 4, to: 6, au: 0.3, lith: 'SH' },
      ],
    };
    let renderer;
    await act(async () => {
      renderer = create(
        <BaselodeStripLogToolUI hole={named} tracks={[{ id: 'l', property: 'au', chartType: 'line', colorBy: 'lith' }]} />,
        { createNodeMock: nodeMock },
      );
    });
    const chips = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__chip' });
    expect(chips.map(text)).toEqual(['Uncategorised', 'SH', 'Uncategorised']);
    const swatches = chips.map((chip) => chip.findByProps({ className: 'baselode-tool-strip-log__chip-swatch' }).props.style.backgroundColor);
    expect(new Set(swatches).size).toBe(3);
  });

  it('says which column a colour-by track follows', async () => {
    const renderer = await mount({
      tracks: [tracks[0], { id: 'g2', property: 'cu', chartType: 'markers', colorBy: 'alt' }],
    });
    const notes = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__legend-note' }).map(text);
    expect(notes).toEqual(['Coloured by lith', 'Coloured by alt']);
    const titles = renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' })
      .findAllByProps({ className: 'baselode-tool-strip-log__chips-title' }).map(text);
    expect(titles).toEqual(['lith', 'alt']);
  });

  it('lists only categories a band track drew', async () => {
    const zeroLength = {
      id: 'DH3',
      points: [
        { from: 0, to: 2, lith: 'SH' },
        { from: 5, to: 5, lith: 'QV' },
        { from: 2, to: 4, lith: 'BIF' },
      ],
    };
    let renderer;
    await act(async () => {
      renderer = create(
        <BaselodeStripLogToolUI hole={zeroLength} tracks={[tracks[1]]} />,
        { createNodeMock: nodeMock },
      );
    });
    expect(chipLabels(renderer.root.findByProps({ className: 'baselode-tool-strip-log__chips' }))).toEqual(['SH', 'BIF']);
  });

  it('leaves out a track whose legend is switched off', async () => {
    const renderer = await mount({
      tracks: [tracks[0], { ...tracks[1], showLegend: false }, { id: 'alt', property: 'alt', displayType: 'categorical', chartType: 'categorical', showLegend: false }],
    });
    const groups = renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' })
      .findAllByProps({ className: 'baselode-tool-strip-log__chips' });
    expect(groups.map(chipLabels)).toEqual([['SH', 'BIF']]);
    const hidden = await mount({ tracks: [{ ...tracks[1], showLegend: false }] });
    expect(hidden.root.findAllByProps({ className: 'baselode-tool-strip-log__chips' })).toHaveLength(0);
  });

  it('hides and shows a track\'s traces from its chips', async () => {
    const renderer = await mount({ tracks: [{ id: 'm', property: 'au', chartType: 'multi-line', multiProps: ['au', 'cu'] }] });
    const toggle = () => toggles(renderer.root)[1];
    const visibility = () => Plotly.react.mock.lastCall[1].filter((trace) => trace.name).map((trace) => trace.visible ?? true);
    expect(visibility()).toEqual([true, true]);
    await act(async () => toggle().props.onClick());
    expect(toggle().props['aria-pressed']).toBe(false);
    expect(visibility()).toEqual([true, 'legendonly']);
    await act(async () => toggle().props.onClick());
    expect(visibility()).toEqual([true, true]);
  });

  it('hides a category in every track from the key', async () => {
    const renderer = await mount({ tracks });
    const bif = toggles(renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' }))[1];
    expect(text(bif)).toBe('BIF');
    await act(async () => bif.props.onClick());
    const latest = new Map();
    Plotly.react.mock.calls.forEach(([target, data]) => latest.set(target, data));
    const states = [...latest.values()].map((data) => data.filter((trace) => trace.name === 'BIF').map((trace) => trace.visible));
    expect(states).toEqual([['legendonly'], ['legendonly']]);
  });

  it('downloads the chart with Plotly\'s legend drawn in', async () => {
    await mount({ showModeBar: true, tracks: [{ id: 'm', property: 'au', chartType: 'multi-line', multiProps: ['au', 'cu'] }] });
    const [, data, layout, config] = Plotly.react.mock.lastCall;
    expect(layout.showlegend).toBe(false);
    expect(config.modeBarButtonsToRemove).toContain('toImage');
    const button = config.modeBarButtonsToAdd.find((entry) => entry.name === 'downloadWithLegend');
    await button.click({ data, layout, _fullLayout: { width: 300, height: 400 } });
    const [figure, options] = Plotly.downloadImage.mock.lastCall;
    expect(figure.layout.showlegend).toBe(true);
    expect(figure.layout.margin.t).toBeGreaterThan(layout.margin.t);
    expect(options).toMatchObject({ format: 'png', width: 300 });
    expect(options.height).toBeGreaterThan(400);
  });

  it('groups no-data line runs apart from a category with the same name', () => {
    const named = {
      id: 'DH5',
      points: [
        { from: 0, to: 2, au: 0.1, lith: 'Uncategorised' },
        { from: 2, to: 4, au: 0.4, lith: '' },
      ],
    };
    const config = buildPlotConfig({
      points: buildIntervalPoints(named, 'au', false),
      property: 'au',
      chartType: 'line',
      colorBy: { property: 'lith', segments: buildIntervalPoints(named, 'lith', true) },
    });
    const groups = new Set(config.data.filter((trace) => trace.name === 'Uncategorised').map((trace) => trace.legendgroup));
    expect(groups.size).toBe(2);
  });

  it('shows every assay again when the track changes chart', async () => {
    const multi = { id: 'm', property: 'au', chartType: 'multi-line', multiProps: ['au', 'cu'] };
    const renderer = await mount({ tracks: [multi] });
    const cuVisible = () => Plotly.react.mock.lastCall[1].find((trace) => trace.name === 'cu')?.visible ?? true;
    await act(async () => toggles(renderer.root)[1].props.onClick());
    expect(cuVisible()).toBe('legendonly');
    await act(async () => renderer.update(
      <BaselodeStripLogToolUI hole={hole} tracks={[{ ...multi, chartType: 'multi-stacked' }]} />,
    ));
    expect(cuVisible()).toBe(true);
  });

  it('lists category bands in a downloaded image', async () => {
    await mount({ showModeBar: true, tracks: [tracks[1]] });
    const [, data, layout, config] = Plotly.react.mock.lastCall;
    expect(data.every((trace) => trace.showlegend === false)).toBe(true);
    const button = config.modeBarButtonsToAdd.find((entry) => entry.name === 'downloadWithLegend');
    await button.click({ data, layout, _fullLayout: { width: 300, height: 400 } });
    const [figure] = Plotly.downloadImage.mock.lastCall;
    expect(figure.data.filter((trace) => trace.showlegend !== false).map((trace) => trace.name)).toEqual(['SH', 'BIF']);
  });

  it('has no subtitle', async () => {
    const renderer = await mount({ tracks, subtitle: '9 intervals · ASSAY' });
    expect(renderer.root.findAll((node) => node.props.className === 'baselode-tool__subtitle')).toHaveLength(0);
    const parsed = SerializableBaselodeStripLogSchema.parse({ id: 's', subtitle: 'x', hole, tracks: [{ property: 'au' }] });
    expect(parsed).not.toHaveProperty('subtitle');
  });

  it('keeps every track\'s depth range when its shallowest category is hidden', async () => {
    const renderer = await mount({ tracks });
    const ranges = () => {
      const latest = new Map();
      Plotly.react.mock.calls.forEach(([target, , layout]) => latest.set(target, layout.yaxis));
      return [...latest.values()].map((yaxis) => ({ autorange: yaxis.autorange, range: yaxis.range }));
    };
    const before = ranges();
    expect(before.every((axis) => axis.autorange === false && axis.range?.length === 2)).toBe(true);
    const sh = toggles(renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' }))[0];
    expect(text(sh)).toBe('SH');
    await act(async () => sh.props.onClick());
    expect(ranges()).toEqual(before);
  });

  it('hides a two-curve chart\'s shading with either curve', async () => {
    const renderer = await mount({ tracks: [{ id: 't', property: 'au', chartType: 'two-curve', multiProps: ['au', 'cu'] }] });
    const unnamed = () => Plotly.react.mock.lastCall[1].filter((trace) => !trace.name).map((trace) => trace.visible ?? true);
    expect(unnamed().length).toBeGreaterThan(0);
    expect(unnamed().every((visible) => visible === true)).toBe(true);
    await act(async () => toggles(renderer.root)[0].props.onClick());
    expect(unnamed().every((visible) => visible === false)).toBe(true);
  });

  it('applies a key toggle to a colour-by track whose own legend is off', async () => {
    const renderer = await mount({ tracks: [{ ...tracks[0], showLegend: false }, tracks[1]] });
    const bif = toggles(renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' }))[1];
    await act(async () => bif.props.onClick());
    const latest = new Map();
    Plotly.react.mock.calls.forEach(([target, data]) => latest.set(target, data));
    const states = [...latest.values()].map((data) => data.filter((trace) => trace.name === 'BIF').map((trace) => trace.visible));
    expect(states).toEqual([['legendonly'], ['legendonly']]);
  });

  it('shows every assay when returning to a chart type', async () => {
    const multi = { id: 'm', property: 'au', chartType: 'multi-line', multiProps: ['au', 'cu'] };
    const renderer = await mount({ tracks: [multi] });
    const cuVisible = () => Plotly.react.mock.lastCall[1].find((trace) => trace.name === 'cu')?.visible ?? true;
    await act(async () => toggles(renderer.root)[1].props.onClick());
    expect(cuVisible()).toBe('legendonly');
    await act(async () => renderer.update(<BaselodeStripLogToolUI hole={hole} tracks={[{ ...multi, chartType: 'multi-stacked' }]} />));
    await act(async () => renderer.update(<BaselodeStripLogToolUI hole={hole} tracks={[multi]} />));
    expect(cuVisible()).toBe(true);
  });
});
