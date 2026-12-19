/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create } from 'react-test-renderer';
import Plotly from 'plotly.js-dist-min';
import { BaselodeStripLogToolUI } from '../src/tool-ui/BaselodeStripLogToolUI.jsx';
import { resolveTrackSettings, TrackSettingsMenu } from '../src/viz/TrackSettings.jsx';
import { GRADED_COLOR_BY, getChartOptions } from '../src/data/columnMeta.js';
import { buildIntervalPoints, buildPlotConfig } from '../src/viz/drillholeViz.js';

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
    { from: 0, to: 2, au: 0.1, cu: 120, lith: 'BIF' },
    { from: 2, to: 4, au: 0.4, cu: 300, lith: 'SH' },
    { from: 4, to: 6, au: 0.2, cu: 90, lith: 'BIF' },
  ],
};

function nodeMock() {
  return { on: vi.fn(), removeAllListeners: vi.fn(), replaceChildren: vi.fn() };
}

const text = (node) => node.children.map((child) => (typeof child === 'string' ? child : text(child))).join('');
const lastLayout = () => Plotly.react.mock.lastCall[2];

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

async function openSettings(renderer, index = 0) {
  const button = renderer.root.findAllByProps({ 'aria-label': 'Track settings' })[index];
  await act(async () => button.props.onClick());
  return renderer.root.findAllByProps({ role: 'menu' })[0];
}

describe('resolveTrackSettings', () => {
  const numericOptions = getChartOptions('numeric');

  it('offers what the track can use', () => {
    const markers = resolveTrackSettings({ displayType: 'numeric', chartType: 'markers+line', chartOptions: numericOptions });
    expect(markers).toMatchObject({ chartType: true, colorBy: true, graded: true, lineToggles: false, logScale: true, startFromZero: true, any: true });
    const line = resolveTrackSettings({ displayType: 'numeric', chartType: 'line', chartOptions: numericOptions, stepped: true });
    expect(line).toMatchObject({ lineToggles: true, colorBy: false });
    const bands = resolveTrackSettings({ displayType: 'categorical', chartType: 'categorical', chartOptions: getChartOptions('categorical') });
    expect(bands).toMatchObject({ patterns: true, colorBy: false, logScale: false });
  });

  it('offers nothing when neither the chart type nor display options are allowed', () => {
    expect(resolveTrackSettings({
      displayType: 'numeric', chartType: 'line', chartOptions: numericOptions, allowChartType: false, displayOptions: false,
    }).any).toBe(false);
  });

  it('renders no gear when there is nothing to offer', async () => {
    let renderer;
    await act(async () => { renderer = create(<TrackSettingsMenu settings={{ any: false }} onChange={() => {}} />); });
    expect(renderer.toJSON()).toBeNull();
  });
});

describe('strip-log Tool UI labels', () => {
  it('names each track once: no Property or Chart labels and no value-axis title', async () => {
    const renderer = await mount({
      tracks: [{ id: 'au', property: 'au' }],
      allowPropertySelection: true,
      allowChartTypeSelection: true,
    });
    const card = text(renderer.root.findByProps({ className: 'baselode-tool-strip-log__tracks' }));
    expect(card).not.toMatch(/Property|Chart/);
    expect(renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__track-title' })).toHaveLength(0);
    expect(renderer.root.findByProps({ 'aria-label': 'Property' }).props.value).toBe('au');
    expect(lastLayout().xaxis.title.text).toBe('');
  });

  it('puts the title beside the gear when the property is fixed', async () => {
    const renderer = await mount({ tracks: [{ id: 'au', property: 'au' }], allowChartTypeSelection: true });
    const row = renderer.root.findByProps({ className: 'baselode-tool-strip-log__controls' });
    expect(row.findAllByProps({ className: 'baselode-tool-strip-log__track-title' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__track-title' })).toHaveLength(1);
    expect(row.findAllByProps({ 'aria-label': 'Track settings' })).toHaveLength(1);
  });

  it('shows the gear by default', async () => {
    const renderer = await mount({ tracks: [{ id: 'au', property: 'au' }] });
    expect(renderer.root.findAllByProps({ 'aria-label': 'Track settings' })).toHaveLength(1);
  });

  it('keeps a plain title and no gear when nothing can change', async () => {
    for (const props of [
      { tracks: [{ id: 'au', property: 'au' }], allowChartTypeSelection: false },
      { tracks: [{ id: 'au', property: 'au', allowChartTypeSelection: false }] },
    ]) {
      const renderer = await mount(props);
      expect(renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__track-title' })).toHaveLength(1);
      expect(renderer.root.findAllByProps({ 'aria-label': 'Track settings' })).toHaveLength(0);
    }
  });

  it('shows a custom track label above the property dropdown', async () => {
    const renderer = await mount({ tracks: [{ id: 'au', property: 'au', label: 'Gold' }], allowPropertySelection: true });
    const [title] = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__track-title' });
    expect(text(title)).toBe('Gold');
    expect(renderer.root.findAllByProps({ 'aria-label': 'Property' })).toHaveLength(1);
  });

  it('leaves room for the mode bar only when it shows', async () => {
    await mount({ tracks: [{ id: 'au', property: 'au' }] });
    const withoutBar = lastLayout().margin.t;
    await mount({ tracks: [{ id: 'au', property: 'au' }], showModeBar: true });
    expect(lastLayout().margin.t).toBeGreaterThan(withoutBar);
  });
});

describe('strip-log Tool UI settings gear', () => {
  it('offers the standard strip log options and applies them', async () => {
    const onTrackChange = vi.fn();
    const renderer = await mount({
      tracks: [{ id: 'au', property: 'au', chartType: 'markers+line' }],
      allowChartTypeSelection: true,
      onTrackChange,
    });
    let menu = await openSettings(renderer);
    expect(text(menu)).toMatch(/Chart.*Colour.*Log scale.*Start at 0/);
    const colour = menu.findByProps({ 'aria-label': 'Colour by' });
    expect(colour.findAllByType('option').map((o) => o.props.value)).toEqual(['', GRADED_COLOR_BY, 'lith']);

    await act(async () => menu.findAllByType('input')[0].props.onChange({ target: { checked: true } }));
    expect(onTrackChange).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'au', logScale: true }));
    expect(lastLayout().xaxis.type).toBe('log');

    menu = renderer.root.findByProps({ role: 'menu' });
    await act(async () => menu.findByProps({ 'aria-label': 'Colour by' }).props.onChange({ target: { value: GRADED_COLOR_BY } }));
    const { marker } = Plotly.react.mock.lastCall[1][0];
    expect(Array.isArray(marker.color)).toBe(true);

    menu = renderer.root.findByProps({ role: 'menu' });
    await act(async () => menu.findByProps({ 'aria-label': 'Chart type' }).props.onChange({ target: { value: 'line' } }));
    menu = renderer.root.findByProps({ role: 'menu' });
    expect(text(menu)).toMatch(/Stepped.*Fill/);
    expect(onTrackChange).toHaveBeenLastCalledWith(expect.objectContaining({ chartType: 'line' }));
  });

  it('offers hatch patterns on categorical bands', async () => {
    const renderer = await mount({ tracks: [{ id: 'lith', property: 'lith' }], allowChartTypeSelection: true });
    const menu = await openSettings(renderer);
    expect(text(menu)).toMatch(/Hatch patterns/);
    expect(text(menu)).not.toMatch(/Colour|Log scale/);
  });

  it('chooses the assays of a multi-property chart in the settings menu, keeping one header row', async () => {
    const onTrackChange = vi.fn();
    const renderer = await mount({
      tracks: [{ id: 'au', property: 'au', chartType: 'multi-line' }, { id: 'cu', property: 'cu' }],
      allowPropertySelection: true,
      onTrackChange,
    });
    // No list box in the header: the multi track names its assays instead.
    expect(renderer.root.findAllByType('select').filter((node) => node.props.multiple)).toHaveLength(0);
    expect(renderer.root.findAllByProps({ 'aria-label': 'Property' })).toHaveLength(1);
    const [title] = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__track-title' });
    expect(text(title)).toBe('au, cu');
    const menu = await openSettings(renderer);
    const assays = menu.findByProps({ className: 'plot-settings-field plot-settings-assays' });
    const boxes = assays.findAllByType('input');
    expect(boxes.map((box) => box.props.checked)).toEqual([true, true]);
    await act(async () => boxes[0].props.onChange({ target: { checked: false } }));
    expect(onTrackChange).toHaveBeenLastCalledWith(expect.objectContaining({ multiProps: ['cu'] }));
    expect(Plotly.react.mock.calls.at(-1)[1].map((trace) => trace.name)).toEqual(['cu']);
    // The last assay stays.
    const last = renderer.root.findByProps({ className: 'plot-settings-field plot-settings-assays' }).findAllByType('input')[1];
    const calls = onTrackChange.mock.calls.length;
    await act(async () => last.props.onChange({ target: { checked: false } }));
    expect(onTrackChange).toHaveBeenCalledTimes(calls);
  });
});

describe('settings kept from another chart type', () => {
  const points = buildIntervalPoints(hole, 'au', false);
  const segments = buildIntervalPoints(hole, 'lith', true);
  const build = (options) => buildPlotConfig({ points, property: 'au', isCategorical: false, ...options });

  it('draws graded colour only on markers charts', () => {
    expect(build({ chartType: 'bar', graded: true }).data[0].type).toBe('bar');
    expect(Array.isArray(build({ chartType: 'markers', graded: true }).data[0].marker.color)).toBe(true);
  });

  it('offers graded colour and log scale one at a time', () => {
    const base = { displayType: 'numeric', chartType: 'markers', chartOptions: getChartOptions('numeric') };
    expect(resolveTrackSettings({ ...base, colorBy: GRADED_COLOR_BY })).toMatchObject({ graded: true, logScale: false });
    expect(resolveTrackSettings({ ...base, logScale: true })).toMatchObject({ graded: false, logScale: true });
  });

  it('keeps steps and fill to lines, so a bar can still be coloured by a column', () => {
    const bar = build({ chartType: 'bar', stepped: true, fillArea: true, colorBy: { property: 'lith', segments } });
    expect(bar.data.map((trace) => trace.name)).toEqual(expect.arrayContaining(['BIF', 'SH']));
  });
});

describe('strip-log Tool UI settings round-trip', () => {
  it('drops colorBy when the colour goes back to Default', async () => {
    const onTrackChange = vi.fn();
    const renderer = await mount({
      tracks: [{ id: 'au', property: 'au', chartType: 'markers', colorBy: 'lith' }],
      allowChartTypeSelection: true,
      onTrackChange,
    });
    const menu = await openSettings(renderer);
    await act(async () => menu.findByProps({ 'aria-label': 'Colour by' }).props.onChange({ target: { value: '' } }));
    expect(onTrackChange.mock.lastCall[0]).not.toHaveProperty('colorBy');
  });

  it('starts a point log at 0 m when asked', async () => {
    const deep = { id: 'DH2', points: [{ depth: 40, lith: 'BIF' }, { depth: 44, lith: 'SH' }].map((row) => ({ from: row.depth, to: row.depth + 1, lith: row.lith })) };
    let renderer;
    await act(async () => {
      renderer = create(
        <BaselodeStripLogToolUI hole={deep} tracks={[{ id: 'lith', property: 'lith', chartType: 'point-log', startFromZero: true }]} />,
        { createNodeMock: nodeMock },
      );
    });
    expect(Math.max(...lastLayout().yaxis.range)).toBeGreaterThanOrEqual(44);
    expect(Math.min(...lastLayout().yaxis.range)).toBeLessThanOrEqual(0);
    renderer.unmount();
  });

  it('offers and draws only the assays the track allows', async () => {
    const wide = { id: 'DH3', points: hole.points.map((row, index) => ({ ...row, ni: 10 + index })) };
    const renderer = await act(async () => create(
      <BaselodeStripLogToolUI
        hole={wide}
        tracks={[{ id: 'au', property: 'au', chartType: 'multi-line', propertyOptions: ['au', 'cu', 'lith'] }]}
        allowPropertySelection
      />,
      { createNodeMock: nodeMock },
    ));
    const menu = await openSettings(renderer);
    const labels = menu.findByProps({ className: 'plot-settings-field plot-settings-assays' })
      .findAllByProps({ className: 'plot-toggle' }).map((node) => text(node));
    expect(labels).toEqual(['au', 'cu']);
    expect(Plotly.react.mock.lastCall[1].map((trace) => trace.name)).toEqual(['au', 'cu']);
  });

  it('keeps a two-curve track on exactly two assays', async () => {
    const wide = { id: 'DH3', points: hole.points.map((row, index) => ({ ...row, ni: 10 + index })) };
    const onTrackChange = vi.fn();
    const renderer = await act(async () => create(
      <BaselodeStripLogToolUI
        hole={wide}
        tracks={[{ id: 'au', property: 'au', chartType: 'two-curve' }]}
        allowPropertySelection
        onTrackChange={onTrackChange}
      />,
      { createNodeMock: nodeMock },
    ));
    await openSettings(renderer);
    const boxes = () => renderer.root.findByProps({ className: 'plot-settings-field plot-settings-assays' }).findAllByType('input');
    expect(boxes().map((box) => box.props.checked)).toEqual([true, true, false]);
    await act(async () => boxes()[0].props.onChange({ target: { checked: false } }));
    expect(onTrackChange).not.toHaveBeenCalled();
    await act(async () => boxes()[2].props.onChange({ target: { checked: true } }));
    expect(onTrackChange.mock.lastCall[0].multiProps).toEqual(['ni', 'au']);
    expect(boxes().map((box) => box.props.checked)).toEqual([true, false, true]);
  });

  it('tops a single assay up to two on switching to two-curve', async () => {
    const renderer = await act(async () => create(
      <BaselodeStripLogToolUI hole={hole} tracks={[{ id: 'au', property: 'au', chartType: 'two-curve', multiProps: ['cu'] }]} />,
      { createNodeMock: nodeMock },
    ));
    expect(Plotly.react.mock.lastCall[1].length).toBeGreaterThan(0);
    renderer.unmount();
  });
});

describe('strip-log Tool UI two-curve availability', () => {
  it('offers two-curve only when the track has two numeric columns, and falls back otherwise', async () => {
    const renderer = await act(async () => create(
      <BaselodeStripLogToolUI
        hole={hole}
        tracks={[
          { id: 'one', property: 'au', chartType: 'two-curve', propertyOptions: ['au', 'lith'] },
          { id: 'two', property: 'au', propertyOptions: ['au', 'cu'] },
        ]}
        allowChartTypeSelection
      />,
      { createNodeMock: nodeMock },
    ));
    const chartTypes = async (index) => {
      const menu = await openSettings(renderer, index);
      const values = menu.findByProps({ 'aria-label': 'Chart type' }).findAllByType('option').map((o) => o.props.value);
      await openSettings(renderer, index);
      return values;
    };
    const one = await chartTypes(0);
    expect(one).not.toContain('two-curve');
    expect(renderer.root.findAllByProps({ 'aria-label': 'Chart type' })).toHaveLength(0);
    expect(await chartTypes(1)).toContain('two-curve');
    // The single-assay track asked for two-curve: it draws its default chart.
    const [, firstTrackData] = Plotly.react.mock.calls[0];
    expect(firstTrackData.length).toBeGreaterThan(0);
  });
});

describe('strip-log Tool UI requested assays and depth windows', () => {
  const wide = { id: 'DH4', points: hole.points.map((row, index) => ({ ...row, ni: 10 + index })) };

  it('draws requested assays even when the property picker leaves them out', async () => {
    const renderer = await act(async () => create(
      <BaselodeStripLogToolUI
        hole={wide}
        tracks={[{ id: 'm', property: 'au', chartType: 'multi-line', propertyOptions: ['au', 'ni'], multiProps: ['au', 'cu'] }]}
        allowPropertySelection
      />,
      { createNodeMock: nodeMock },
    ));
    expect(Plotly.react.mock.lastCall[1].map((trace) => trace.name)).toEqual(['au', 'cu']);
    const menu = await openSettings(renderer);
    const labels = menu.findByProps({ className: 'plot-settings-field plot-settings-assays' })
      .findAllByProps({ className: 'plot-toggle' }).map((node) => text(node));
    expect(labels).toEqual(['au', 'ni', 'cu']);
  });

  it('does not offer Start at 0 while a depth window decides the axis', async () => {
    const free = await mount({ tracks: [{ id: 'au', property: 'au' }], allowChartTypeSelection: true });
    expect(text(await openSettings(free))).toMatch(/Start at 0/);
    const windowed = await mount({ tracks: [{ id: 'au', property: 'au' }], allowChartTypeSelection: true, defaultDepthRange: [1, 5] });
    expect(text(await openSettings(windowed))).not.toMatch(/Start at 0/);
  });

  it('counts distinct columns with something to draw before offering two-curve', async () => {
    const gappy = {
      id: 'DH5',
      points: [
        ...hole.points,
        // ni only on rows whose interval cannot be drawn.
        { ni: 5 },
        { from: 9, to: 7, ni: 6 },
      ],
    };
    const renderer = await act(async () => create(
      <BaselodeStripLogToolUI
        hole={gappy}
        tracks={[
          { id: 'dup', property: 'au', propertyOptions: ['au', 'au'] },
          { id: 'ni', property: 'au', propertyOptions: ['au', 'ni'] },
        ]}
        allowChartTypeSelection
      />,
      { createNodeMock: nodeMock },
    ));
    for (const index of [0, 1]) {
      const menu = await openSettings(renderer, index);
      const values = menu.findByProps({ 'aria-label': 'Chart type' }).findAllByType('option').map((o) => o.props.value);
      expect(values).not.toContain('two-curve');
      await openSettings(renderer, index);
    }
  });
});

describe('strip-log Tool UI assay checklist choices', () => {
  const wide = {
    id: 'DH6',
    points: [...hole.points.map((row, index) => ({ ...row, ni: 10 + index })), { zn: 4 }, { from: 9, to: 7, zn: 5 }],
  };

  it('keeps a requested assay as a choice after it is unticked, and leaves out undrawable columns', async () => {
    const onTrackChange = vi.fn();
    const renderer = await act(async () => create(
      <BaselodeStripLogToolUI
        hole={wide}
        tracks={[{ id: 'm', property: 'au', chartType: 'multi-line', propertyOptions: ['au', 'ni', 'zn'], multiProps: ['au', 'cu'] }]}
        allowPropertySelection
        onTrackChange={onTrackChange}
      />,
      { createNodeMock: nodeMock },
    ));
    await openSettings(renderer);
    const checklist = () => renderer.root.findByProps({ className: 'plot-settings-field plot-settings-assays' });
    const labels = () => checklist().findAllByProps({ className: 'plot-toggle' }).map((node) => text(node));
    expect(labels()).toEqual(['au', 'ni', 'cu']);
    const cu = () => checklist().findAllByType('input')[2];
    await act(async () => cu().props.onChange({ target: { checked: false } }));
    expect(onTrackChange.mock.lastCall[0].multiProps).toEqual(['au']);
    expect(labels()).toEqual(['au', 'ni', 'cu']);
    await act(async () => cu().props.onChange({ target: { checked: true } }));
    expect(onTrackChange.mock.lastCall[0].multiProps).toEqual(['au', 'cu']);
  });
});

describe('strip-log Tool UI two-curve from a requested assay', () => {
  it('accepts two-curve after unticking a requested assay the menu still offers', async () => {
    const onTrackChange = vi.fn();
    const renderer = await act(async () => create(
      <BaselodeStripLogToolUI
        hole={hole}
        tracks={[{ id: 'm', property: 'au', chartType: 'multi-line', propertyOptions: ['au'], multiProps: ['au', 'cu'] }]}
        allowPropertySelection
        allowChartTypeSelection
        onTrackChange={onTrackChange}
      />,
      { createNodeMock: nodeMock },
    ));
    await openSettings(renderer);
    const menu = () => renderer.root.findByProps({ role: 'menu' });
    await act(async () => menu().findByProps({ className: 'plot-settings-field plot-settings-assays' })
      .findAllByType('input')[1].props.onChange({ target: { checked: false } }));
    const chartType = () => menu().findByProps({ 'aria-label': 'Chart type' });
    expect(chartType().findAllByType('option').map((o) => o.props.value)).toContain('two-curve');
    await act(async () => chartType().props.onChange({ target: { value: 'two-curve' } }));
    expect(onTrackChange.mock.lastCall[0].chartType).toBe('two-curve');
    expect(Plotly.react.mock.lastCall[1].length).toBeGreaterThan(0);
  });
});
