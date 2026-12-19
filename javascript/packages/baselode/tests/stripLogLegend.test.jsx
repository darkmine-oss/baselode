/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create } from 'react-test-renderer';
import Plotly from 'plotly.js-dist-min';
import { BaselodeStripLogToolUI } from '../src/tool-ui/BaselodeStripLogToolUI.jsx';
import {
  buildSharedCategoryColours,
  categoriesByDepth,
  legendColumnForTrack,
  mergeCategoryLegends,
  seriesLegendItems,
} from '../src/tool-ui/stripLogLegend.js';
import { CATEGORY_PALETTE, numericChartUsesColorBy } from '../src/viz/drillholeViz.js';

vi.mock('plotly.js-dist-min', () => ({
  default: {
    react: vi.fn((target, data, layout) => {
      target.data = data;
      target.layout = structuredClone(layout);
      return Promise.resolve();
    }),
    relayout: vi.fn(() => Promise.resolve()),
    purge: vi.fn(),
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
    expect(mergeCategoryLegends([
      { column: 'lith', items: [{ label: 'BIF', color: 'b' }, grey] },
      null,
      { column: 'lith', items: [{ label: 'SH', color: 's' }, { label: 'BIF', color: 'b' }] },
    ], shared)).toEqual([{ column: 'lith', items: [{ label: 'SH', color: 's' }, { label: 'BIF', color: 'b' }, grey] }]);
    // A category named like the no-data entry keeps its own swatch.
    const named = { label: 'Uncategorised', color: '#2ca02c' };
    expect(mergeCategoryLegends([{ column: 'lith', items: [named, grey] }], shared)[0].items).toEqual([named, grey]);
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

  it('puts a chip row under each track by default', async () => {
    const renderer = await mount({ tracks });
    expect(renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__key' })).toHaveLength(0);
    const lists = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__chips' });
    expect(lists).toHaveLength(2);
    expect(lists.map(chipLabels)).toEqual([['SH', 'BIF'], ['SH', 'BIF']]);
    // The colour-by legend names its column; the category track's dropdown already does.
    expect(lists[0].findAllByProps({ className: 'baselode-tool-strip-log__chips-title' }).map(text)).toEqual(['lith']);
    expect(lists[1].findAllByProps({ className: 'baselode-tool-strip-log__chips-title' })).toHaveLength(0);
  });

  it('shows one shared key per column, and keeps assay legends with their track', async () => {
    const renderer = await mount({
      legendPlacement: 'shared',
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
        <BaselodeStripLogToolUI hole={gappy} legendPlacement="shared" tracks={[tracks[0]]} />,
        { createNodeMock: nodeMock },
      );
    });
    const key = renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' });
    expect(chipLabels(key)).toEqual(['SH', 'Uncategorised']);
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
      legendPlacement: 'shared',
      tracks: [tracks[0], { ...tracks[1], showLegend: false }, { id: 'alt', property: 'alt', displayType: 'categorical', chartType: 'categorical', showLegend: false }],
    });
    const groups = renderer.root.findByProps({ className: 'baselode-tool-strip-log__key' })
      .findAllByProps({ className: 'baselode-tool-strip-log__chips' });
    expect(groups.map(chipLabels)).toEqual([['SH', 'BIF']]);
    const hidden = await mount({ tracks: [{ ...tracks[1], showLegend: false }] });
    expect(hidden.root.findAllByProps({ className: 'baselode-tool-strip-log__chips' })).toHaveLength(0);
  });
});
