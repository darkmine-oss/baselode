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

  it('does not redraw when the parent re-renders with new callbacks', async () => {
    const renderer = await mount({ onDepthRangeChange: () => {}, onIntervalClick: () => {} });
    expect(Plotly.react).toHaveBeenCalledTimes(2);
    await act(async () => {
      renderer.update(<BaselodeStripLogToolUI hole={hole} tracks={tracks} onDepthRangeChange={() => {}} onIntervalClick={() => {}} />);
    });
    expect(Plotly.react).toHaveBeenCalledTimes(2);
    expect(Plotly.relayout).not.toHaveBeenCalled();
  });

  it('redraws to the controlled range after the parent rejects a zoom', async () => {
    const ui = () => <BaselodeStripLogToolUI hole={hole} tracks={tracks} depthRange={[1, 5]} onDepthRangeChange={() => {}} />;
    const renderer = await mount({ depthRange: [1, 5], onDepthRangeChange: () => {} });
    const [target] = Plotly.react.mock.calls[0];
    // The user zooms: Plotly changes its own axis, then reports it.
    target.layout.yaxis = { ...target.layout.yaxis, range: [4, 2] };
    const relayout = target.on.mock.calls.filter(([name]) => name === 'plotly_relayout').at(-1)[1];
    await act(async () => { relayout({ 'yaxis.range[0]': 4, 'yaxis.range[1]': 2 }); });
    // The parent keeps its range.
    await act(async () => { renderer.update(ui()); });
    expect(target.layout.yaxis.range).toEqual([5, 1]);
  });

  it('calls the latest callbacks after a re-render', async () => {
    const first = vi.fn();
    const latest = vi.fn();
    const renderer = await mount({ onDepthRangeChange: first });
    await act(async () => {
      renderer.update(<BaselodeStripLogToolUI hole={hole} tracks={tracks} onDepthRangeChange={latest} />);
    });
    const [target] = Plotly.react.mock.calls.at(-1);
    const relayout = target.on.mock.calls.filter(([name]) => name === 'plotly_relayout').at(-1)[1];
    await act(async () => { relayout({ 'yaxis.range[0]': 4, 'yaxis.range[1]': 2 }); });
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith(expect.objectContaining({ depthRange: [2, 4] }));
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
  });

  it('passes every controlled patch to the owner, including reversals in one batch', async () => {
    let setter;
    function Parent() {
      const [value, setValue] = useState({ prop: 'au' });
      const [, set] = useControllable({ value, onChange: setValue, defaultValue: {} });
      setter = set;
      return <span data-prop={value.prop} />;
    }
    let renderer;
    await act(async () => { renderer = create(<Parent />); });
    await act(async () => { setter({ prop: 'cu' }); setter({ prop: 'au' }); });
    expect(renderer.root.findByType('span').props['data-prop']).toBe('au');
  });

  it('applies a patch from a setter captured before the value changed', async () => {
    let setter;
    function Parent() {
      const [value, setValue] = useState({ prop: 'au' });
      const [, set] = useControllable({ value, onChange: setValue, defaultValue: {} });
      if (!setter) setter = set;
      return <span data-prop={value.prop} />;
    }
    let renderer;
    await act(async () => { renderer = create(<Parent />); });
    const stale = setter;
    await act(async () => { stale({ prop: 'cu' }); });
    await act(async () => { stale({ prop: 'au' }); });
    expect(renderer.root.findByType('span').props['data-prop']).toBe('au');
  });

  it('applies uncontrolled patches that add a key or use a symbol key', async () => {
    const sym = Symbol('k');
    const seen = [];
    await act(async () => { create(<Probe patch={{ extra: undefined }} seen={seen} />); });
    expect(Object.hasOwn(seen.at(-1), 'extra')).toBe(true);
    const seen2 = [];
    await act(async () => { create(<Probe patch={{ [sym]: 2 }} seen={seen2} />); });
    expect(seen2.at(-1)[sym]).toBe(2);
  });
});

describe('trace grid in-place edits', () => {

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
