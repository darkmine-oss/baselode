/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create } from 'react-test-renderer';
import { useEffect, useState } from 'react';
import Plotly from 'plotly.js-dist-min';
import { BaselodeStripLogToolUI } from '../src/tool-ui/BaselodeStripLogToolUI.jsx';
import { useControllable } from '../src/panels/useControllable.js';
import useDrillholeTraceGrid from '../src/viz/useDrillholeTraceGrid.jsx';
import TracePlot from '../src/viz/TracePlot.jsx';

vi.mock('plotly.js-dist-min', () => ({
  default: {
    react: vi.fn((target, data, layout) => {
      target.data = data;
      target.layout = structuredClone(layout);
      return Promise.resolve();
    }),
    relayout: vi.fn((target, update) => {
      if (update['yaxis.range']) target.layout.yaxis = { ...target.layout.yaxis, range: update['yaxis.range'] };
      return Promise.resolve();
    }),
    purge: vi.fn(),
  },
}));

const hole = {
  id: 'DH1',
  points: [
    { from: 0, to: 2, au: 0.1, lith: 'BIF' },
    { from: 2, to: 4, au: 0.4, lith: 'SH' },
    { from: 4, to: 6, au: 0.2, lith: 'BIF' },
  ],
};
const tracks = [{ id: 'au', property: 'au' }, { id: 'lith', property: 'lith' }];

function nodeMock() {
  return { on: vi.fn(), removeAllListeners: vi.fn(), replaceChildren: vi.fn() };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(() => vi.unstubAllGlobals());

describe('strip-log Tool UI redraws', () => {
  async function mount(props) {
    let renderer;
    await act(async () => {
      renderer = create(<BaselodeStripLogToolUI hole={hole} tracks={tracks} {...props} />, { createNodeMock: nodeMock });
    });
    return renderer;
  }

  it('does not redraw when the parent re-renders with new callbacks and an equal depth range', async () => {
    const renderer = await mount({ depthRange: [1, 5], onDepthRangeChange: () => {}, onIntervalClick: () => {} });
    expect(Plotly.react).toHaveBeenCalledTimes(2);
    await act(async () => {
      renderer.update(<BaselodeStripLogToolUI hole={hole} tracks={tracks} depthRange={[1, 5]} onDepthRangeChange={() => {}} onIntervalClick={() => {}} />);
    });
    expect(Plotly.react).toHaveBeenCalledTimes(2);
    expect(Plotly.relayout).not.toHaveBeenCalled();
  });

  it('applies a new depth range by relayout, without redrawing the traces', async () => {
    const renderer = await mount({ depthRange: [1, 5] });
    await act(async () => {
      renderer.update(<BaselodeStripLogToolUI hole={hole} tracks={tracks} depthRange={[2, 3]} />);
    });
    expect(Plotly.react).toHaveBeenCalledTimes(2);
    expect(Plotly.relayout).toHaveBeenCalledTimes(2);
    expect(Plotly.relayout.mock.calls[0][1]).toEqual({ 'yaxis.autorange': false, 'yaxis.range': [3, 2] });
  });

  it('shares a zoom across tracks once, without echoing it back to the caller', async () => {
    const onDepthRangeChange = vi.fn();
    const renderer = await mount({ onDepthRangeChange });
    const plotTargets = Plotly.react.mock.calls.map(([target]) => target);
    expect(plotTargets).toHaveLength(2);
    const relayoutHandler = (target) => target.on.mock.calls.find(([name]) => name === 'plotly_relayout')[1];

    // Plotly has already applied the user's zoom when it reports it.
    plotTargets[0].layout.yaxis = { ...plotTargets[0].layout.yaxis, range: [4, 1] };
    await act(async () => { relayoutHandler(plotTargets[0])({ 'yaxis.range[0]': 4, 'yaxis.range[1]': 1 }); });
    expect(onDepthRangeChange).toHaveBeenCalledTimes(1);
    expect(onDepthRangeChange.mock.calls[0][0].depthRange).toEqual([1, 4]);
    // The other track follows by relayout; the zoomed one already shows it.
    expect(Plotly.react).toHaveBeenCalledTimes(2);
    expect(Plotly.relayout).toHaveBeenCalledTimes(1);
    expect(Plotly.relayout.mock.calls[0][0]).toBe(plotTargets[1]);
    // Its own relayout event is not a new change.
    await act(async () => { relayoutHandler(plotTargets[1])({ 'yaxis.range': [4, 1] }); });
    expect(onDepthRangeChange).toHaveBeenCalledTimes(1);
    renderer.unmount();
  });
});

describe('strip-log Tool UI depth sync edge cases', () => {
  const relayoutHandler = (target) => target.on.mock.calls.filter(([name]) => name === 'plotly_relayout').at(-1)[1];

  async function mount(element) {
    let renderer;
    await act(async () => { renderer = create(element, { createNodeMock: nodeMock }); });
    return renderer;
  }

  it('puts a track back when a controlled parent rejects its zoom', async () => {
    const onDepthRangeChange = vi.fn();
    const ui = (range) => <BaselodeStripLogToolUI hole={hole} tracks={tracks} depthRange={range} onDepthRangeChange={onDepthRangeChange} />;
    const renderer = await mount(ui([1, 5]));
    const [zoomed] = Plotly.react.mock.calls.map(([target]) => target);
    zoomed.layout.yaxis = { ...zoomed.layout.yaxis, range: [4, 2] };
    await act(async () => { relayoutHandler(zoomed)({ 'yaxis.range': [4, 2] }); });
    expect(onDepthRangeChange).toHaveBeenCalledTimes(1);
    // The parent keeps [1, 5]: the zoomed track is restored.
    await act(async () => { renderer.update(ui([1, 5])); });
    expect(Plotly.relayout).toHaveBeenCalledWith(zoomed, { 'yaxis.autorange': false, 'yaxis.range': [5, 1] });
    renderer.unmount();
  });

  it('ignores late events from its own earlier relayouts', async () => {
    const onDepthRangeChange = vi.fn();
    const ui = (range) => <BaselodeStripLogToolUI hole={hole} tracks={tracks} depthRange={range} onDepthRangeChange={onDepthRangeChange} />;
    const renderer = await mount(ui([1, 5]));
    const [first] = Plotly.react.mock.calls.map(([target]) => target);
    await act(async () => { renderer.update(ui([2, 4])); });
    await act(async () => { renderer.update(ui([3, 4])); });
    // The event for the [2, 4] relayout arrives after [3, 4] was applied.
    await act(async () => { relayoutHandler(first)({ 'yaxis.range': [4, 2] }); });
    expect(onDepthRangeChange).not.toHaveBeenCalled();
    renderer.unmount();
  });

  it('restores the given range after a double-click autoscale', async () => {
    const onDepthRangeChange = vi.fn();
    const renderer = await mount(<BaselodeStripLogToolUI hole={hole} tracks={tracks} depthRange={[1, 5]} onDepthRangeChange={onDepthRangeChange} />);
    const [track] = Plotly.react.mock.calls.map(([target]) => target);
    track.layout.yaxis = { ...track.layout.yaxis, autorange: true, range: [6.25, -0.25] };
    await act(async () => { relayoutHandler(track)({ 'yaxis.autorange': true }); });
    expect(Plotly.relayout).toHaveBeenCalledWith(track, { 'yaxis.autorange': false, 'yaxis.range': [5, 1] });
    expect(onDepthRangeChange).not.toHaveBeenCalled();
    renderer.unmount();
  });

  it('remembers its pending relayouts across a redraw', async () => {
    const onDepthRangeChange = vi.fn();
    const ui = (range, height) => <BaselodeStripLogToolUI hole={hole} tracks={tracks} depthRange={range} height={height} onDepthRangeChange={onDepthRangeChange} />;
    const renderer = await mount(ui([1, 5], 400));
    const [first] = Plotly.react.mock.calls.map(([target]) => target);
    await act(async () => { renderer.update(ui([2, 4], 400)); });
    await act(async () => { renderer.update(ui([2, 3], 420)); });
    await act(async () => { relayoutHandler(first)({ 'yaxis.range': [4, 2] }); });
    expect(onDepthRangeChange).not.toHaveBeenCalled();
    renderer.unmount();
  });

  it('does not relayout a track that has no data', async () => {
    vi.stubGlobal('document', { createTextNode: (text) => ({ text }) });
    const empty = { id: 'DH2', points: [] };
    const renderer = await mount(<BaselodeStripLogToolUI hole={hole} tracks={tracks} depthRange={[1, 5]} />);
    await act(async () => { renderer.update(<BaselodeStripLogToolUI hole={empty} tracks={tracks} depthRange={[2, 4]} />); });
    expect(Plotly.relayout).not.toHaveBeenCalled();
    renderer.unmount();
  });
});

describe('panel state', () => {
  function Probe({ value, onChange, patch, seen }) {
    const [state, setState] = useControllable({ value, onChange, defaultValue: { prop: 'au' } });
    seen.push(state);
    useEffect(() => { setState(patch); }, [patch, setState]);
    return null;
  }

  it('ignores patches that change nothing', async () => {
    const seen = [];
    await act(async () => { create(<Probe patch={(current) => (current.prop ? {} : { prop: 'x' })} seen={seen} />); });
    await act(async () => { create(<Probe patch={{ prop: 'au' }} seen={seen} />); });
    expect(new Set(seen).size).toBe(2);
    const onChange = vi.fn();
    await act(async () => { create(<Probe value={{ prop: 'cu' }} onChange={onChange} patch={{ prop: 'cu' }} seen={[]} />); });
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => { create(<Probe value={{ prop: 'cu' }} onChange={onChange} patch={{ prop: 'zn' }} seen={[]} />); });
    expect(onChange).toHaveBeenCalledWith({ prop: 'zn' });
  });
});

describe('TracePlot colour map', () => {
  const props = {
    config: { holeId: 'H1', property: 'lith', chartType: 'categorical' },
    graph: { hole: { id: 'H1' }, points: [{ from: 0, to: 1, z: 0.5, val: 'BIF' }], displayType: 'categorical' },
    holeOptions: ['H1'],
    propertyOptions: ['lith'],
  };

  it('redraws when the colour map changes, not when an equal one is passed again', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('requestAnimationFrame', (callback) => { callback(); return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const body = { clientWidth: 200, clientHeight: 400 };
    let renderer;
    const target = {};
    const createNodeMock = (element) => (element.props.className === 'plot-card__body' ? body : target);
    await act(async () => { renderer = create(<TracePlot {...props} colourMap={{ BIF: '#ff0000' }} />, { createNodeMock }); });
    const draws = Plotly.react.mock.calls.length;
    expect(draws).toBeGreaterThan(0);
    await act(async () => { renderer.update(<TracePlot {...props} colourMap={{ BIF: '#ff0000' }} />); });
    expect(Plotly.react).toHaveBeenCalledTimes(draws);
    await act(async () => { renderer.update(<TracePlot {...props} colourMap={{ BIF: '#00ff00' }} />); });
    expect(Plotly.react).toHaveBeenCalledTimes(draws + 1);
    await act(async () => renderer.unmount());
  });
});

describe('trace grid per-track memoisation', () => {
  it('keeps unchanged tracks when another track changes', async () => {
    const extraHoles = [
      { id: 'A', points: [{ from: 0, to: 1, au: 1, lith: 'x' }, { from: 1, to: 2, au: 2, lith: 'y' }] },
      { id: 'B', points: [{ from: 0, to: 1, au: 3, lith: 'z' }] },
    ];
    let grid;
    function Harness() {
      grid = useDrillholeTraceGrid({ extraHoles, plotCount: 2 });
      return null;
    }
    await act(async () => { create(<Harness />); });
    const before = grid.traceGraphs;
    expect(before.map((g) => g.config.holeId)).toEqual(['A', 'B']);
    await act(async () => { grid.handleConfigChange(1, { property: 'lith' }); });
    expect(grid.traceGraphs[1].config.property).toBe('lith');
    expect(grid.traceGraphs[0]).toBe(before[0]);
    expect(grid.traceGraphs[1]).not.toBe(before[1]);
  });

  it('rebuilds a track whose values were edited in place', async () => {
    const holeA = { id: 'A', points: [{ from: 0, to: 1, au: 5 }] };
    let grid;
    let setExtra;
    function Harness() {
      const [extra, set] = useState([holeA]);
      setExtra = set;
      grid = useDrillholeTraceGrid({ extraHoles: extra, plotCount: 1 });
      return null;
    }
    await act(async () => { create(<Harness />); });
    const value = (g) => JSON.stringify(g.points);
    const before = value(grid.traceGraphs[0]);
    holeA.points[0].au = 15;
    await act(async () => { setExtra([holeA]); });
    expect(value(grid.traceGraphs[0])).not.toBe(before);
    expect(value(grid.traceGraphs[0])).toContain('15');
  });

  it('rebuilds a track whose hole gained rows in place', async () => {
    const holeA = { id: 'A', points: [{ from: 0, to: 1, au: 1 }] };
    let grid;
    let setExtra;
    function Harness() {
      const [extra, set] = useState([holeA]);
      setExtra = set;
      grid = useDrillholeTraceGrid({ extraHoles: extra, plotCount: 1 });
      return null;
    }
    await act(async () => { create(<Harness />); });
    expect(grid.traceGraphs[0].points.length).toBeGreaterThan(0);
    const before = grid.traceGraphs[0].points.length;
    holeA.points.push({ from: 1, to: 2, au: 3 });
    await act(async () => { setExtra([holeA]); });
    expect(grid.traceGraphs[0].points.length).toBeGreaterThan(before);
  });
});
