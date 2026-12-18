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

  it('keeps a plain title and no gear when nothing can change', async () => {
    const renderer = await mount({ tracks: [{ id: 'au', property: 'au' }] });
    expect(renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__track-title' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ 'aria-label': 'Track settings' })).toHaveLength(0);
  });

  it('shows a custom track label above the property dropdown', async () => {
    const renderer = await mount({ tracks: [{ id: 'au', property: 'au', label: 'Gold' }], allowPropertySelection: true });
    const [title] = renderer.root.findAllByProps({ className: 'baselode-tool-strip-log__track-title' });
    expect(text(title)).toBe('Gold');
    expect(renderer.root.findAllByProps({ 'aria-label': 'Property' })).toHaveLength(1);
  });

  it('leaves room for the mode bar only when it shows', async () => {
    await mount({ tracks: [{ id: 'au', property: 'au' }] });
    expect(lastLayout().margin.t).toBe(12);
    await mount({ tracks: [{ id: 'au', property: 'au' }], showModeBar: true });
    expect(lastLayout().margin.t).toBe(28);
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

  it('lists the assays of a multi-property chart in place of the property dropdown', async () => {
    const onTrackChange = vi.fn();
    const renderer = await mount({
      tracks: [{ id: 'au', property: 'au', chartType: 'multi-line' }],
      allowPropertySelection: true,
      allowChartTypeSelection: true,
      onTrackChange,
    });
    expect(renderer.root.findAllByProps({ 'aria-label': 'Property' })).toHaveLength(0);
    const assays = renderer.root.findByProps({ 'aria-label': 'Assays' });
    expect(assays.props.value).toEqual(['au', 'cu']);
    await act(async () => assays.props.onChange({ target: { selectedOptions: [{ value: 'cu' }] } }));
    expect(onTrackChange).toHaveBeenLastCalledWith(expect.objectContaining({ multiProps: ['cu'] }));
    expect(Plotly.react.mock.lastCall[1].map((trace) => trace.name)).toEqual(['cu']);
  });
});
