/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { act, create as createTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('plotly.js-dist-min', () => ({
  default: {
    react: vi.fn(() => Promise.resolve()),
    purge: vi.fn(),
    Plots: { resize: vi.fn() },
  },
}));

// No DOM here: a stand-in root hands what mount draws to the test renderer.
const roots = [];
vi.mock('react-dom/client', () => ({
  createRoot: vi.fn((element) => {
    const root = {
      element,
      renderer: null,
      render: vi.fn((node) => {
        act(() => {
          if (root.renderer) root.renderer.update(node);
          else root.renderer = createTestRenderer(node, { createNodeMock: () => ({ on() {}, removeListener() {} }) });
        });
      }),
      unmount: vi.fn(() => act(() => root.renderer?.unmount())),
    };
    roots.push(root);
    return root;
  }),
}));

import Plotly from 'plotly.js-dist-min';
import { mountBaselodeToolUi } from '../src/tool-ui/mount.jsx';
import * as mountEntry from '../src/tool-ui/mount.jsx';
import { BaselodeScatterPlotToolUI } from '../src/tool-ui/BaselodeScatterPlotToolUI.jsx';
import { BaselodeToolUiThemeProvider } from '../src/tool-ui/hostTheme.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const element = { appendChild() {} };
const ROWS = [{ au: 0.1, cu: 10 }, { au: 0.4, cu: 40 }];
const SCATTER = { id: 'xy', rows: ROWS, xProp: 'au', yProp: 'cu' };
const text = (root) => JSON.stringify(root.renderer.toJSON());

beforeEach(() => {
  roots.length = 0;
});

describe('mountBaselodeToolUi', () => {
  it('draws a result and reports interactions to onEvent', () => {
    const onEvent = vi.fn();
    mountBaselodeToolUi(element, 'scatter-plot', SCATTER, { onEvent, toolCallId: 'call-1' });
    const [root] = roots;
    expect(root.element).toBe(element);
    const chart = root.renderer.root.findByType(BaselodeScatterPlotToolUI);
    expect(chart.props.rows).toEqual(ROWS);
    chart.props.onPointClick({ rowIndexes: [1], rows: [ROWS[1]] });
    expect(onEvent).toHaveBeenCalledWith({
      type: 'point-click',
      kind: 'scatter-plot',
      toolName: 'baselode_scatter_plot',
      toolCallId: 'call-1',
      payload: { rowIndexes: [1], rows: [ROWS[1]] },
    });
  });

  it('shows a state card for an invalid or empty result instead of throwing', () => {
    const widget = mountBaselodeToolUi(element, 'scatter-plot', { id: 'xy', rows: ROWS });
    const [root] = roots;
    expect(text(root)).toContain('invalid visualisation contract');
    expect(text(root)).toContain('xProp');
    widget.update({ ...SCATTER, rows: [] });
    expect(text(root)).toContain('no visualisation data');
    widget.update(null);
    expect(text(root)).toContain('no visualisation data');
  });

  it('redraws on update, merging new options over the current ones', () => {
    const first = vi.fn();
    const second = vi.fn();
    const widget = mountBaselodeToolUi(element, 'scatter-plot', SCATTER, { onEvent: first, toolName: 'plot' });
    widget.update({ ...SCATTER, rows: [ROWS[0]] }, { onEvent: second });
    const [root] = roots;
    const chart = root.renderer.root.findByType(BaselodeScatterPlotToolUI);
    expect(chart.props.rows).toEqual([ROWS[0]]);
    chart.props.onPointClick({ rowIndexes: [0], rows: [ROWS[0]] });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(expect.objectContaining({ toolName: 'plot' }));
  });

  it('changes theme without replacing the widget', async () => {
    const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
    const widget = mountBaselodeToolUi(element, 'scatter-plot', SCATTER);
    const [root] = roots;
    expect(root.renderer.root.findByType(BaselodeToolUiThemeProvider).props.theme).toBe('auto');
    await settle();
    Plotly.purge.mockClear();
    const parsedRows = root.renderer.root.findByType(BaselodeScatterPlotToolUI).props.rows;
    widget.setOptions({ theme: 'dark' });
    await settle();
    // Not re-parsed: the widget gets the same data objects, so nothing resets.
    expect(root.renderer.root.findByType(BaselodeScatterPlotToolUI).props.rows).toBe(parsedRows);
    expect(root.renderer.root.findByType(BaselodeToolUiThemeProvider).props.theme).toBe('dark');
    // A remount would tear the chart down (and lose widget state).
    expect(Plotly.purge).not.toHaveBeenCalled();
    // Plotly keeps the user's zoom across the redraw.
    expect(Plotly.react.mock.calls.at(-1)[2].uirevision).toBe('xy');
    widget.unmount();
    await settle();
    expect(Plotly.purge).toHaveBeenCalled();
  });

  it('starts a widget afresh for a different result id, keeps it for the same id', async () => {
    const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
    const widget = mountBaselodeToolUi(element, 'scatter-plot', SCATTER);
    await settle();
    Plotly.purge.mockClear();
    widget.update({ ...SCATTER, rows: [ROWS[0]] });
    await settle();
    expect(Plotly.purge).not.toHaveBeenCalled();
    widget.update({ ...SCATTER, id: 'other' });
    await settle();
    // The old widget was unmounted, taking its zoom and selections with it.
    expect(Plotly.purge).toHaveBeenCalledTimes(1);
  });

  it('keeps the drawn data objects when update sends the same content', () => {
    const widget = mountBaselodeToolUi(element, 'scatter-plot', SCATTER);
    const rows = roots[0].renderer.root.findByType(BaselodeScatterPlotToolUI).props.rows;
    widget.update(JSON.parse(JSON.stringify(SCATTER)));
    expect(roots[0].renderer.root.findByType(BaselodeScatterPlotToolUI).props.rows).toBe(rows);
  });

  it('validates every update, even one that serialises like the last', () => {
    const raster = (cell) => ({
      id: 'r', raster: { data: [[[1, cell], [2, 3]]], transform: [0, 1, 0, 0, 0, -1] },
    });
    const widget = mountBaselodeToolUi(element, 'geophysics-raster', raster(null));
    expect(text(roots[0])).not.toContain('invalid visualisation contract');
    widget.update(raster(Number.NaN)); // JSON writes NaN as null
    expect(text(roots[0])).toContain('invalid visualisation contract');
  });

  it('clears point selections when the rows change', () => {
    const widget = mountBaselodeToolUi(element, 'scatter-plot', SCATTER);
    const revision = () => Plotly.react.mock.calls.at(-1)[2].selectionrevision;
    const first = revision();
    widget.update({ ...SCATTER, rows: [ROWS[1], ROWS[0]] });
    expect(revision()).not.toBe(first);
  });

  it('treats reordered columns as changed data', () => {
    const widget = mountBaselodeToolUi(element, 'scatter-plot', { ...SCATTER, rows: [{ au: 1, cu: 2 }] });
    const rows = roots[0].renderer.root.findByType(BaselodeScatterPlotToolUI).props.rows;
    widget.update({ ...SCATTER, rows: [{ cu: 2, au: 1 }] });
    const next = roots[0].renderer.root.findByType(BaselodeScatterPlotToolUI).props.rows;
    expect(next).not.toBe(rows);
    expect(Object.keys(next[0])).toEqual(['cu', 'au']);
  });

  it('tells NaN from null in accepted row values', () => {
    const widget = mountBaselodeToolUi(element, 'scatter-plot', { ...SCATTER, rows: [{ au: 1, cu: 2, type: null }] });
    widget.update({ ...SCATTER, rows: [{ au: 1, cu: 2, type: Number.NaN }] });
    const rows = roots[0].renderer.root.findByType(BaselodeScatterPlotToolUI).props.rows;
    expect(Number.isNaN(rows[0].type)).toBe(true);
  });

  it('keeps hidden series only while the series stay the same', () => {
    mountBaselodeToolUi(element, 'scatter-plot', { ...SCATTER, colorBy: 'type', rows: [{ au: 1, cu: 2, type: 'a' }, { au: 2, cu: 3, type: 'b' }] });
    expect(Plotly.react.mock.calls.at(-1)[2].legend.uirevision).toBe('a\u0000b');
    mountBaselodeToolUi(element, 'scatter-plot', { ...SCATTER, colorBy: 'type', rows: [{ au: 2, cu: 3, type: 'b' }, { au: 1, cu: 2, type: 'a' }] });
    expect(Plotly.react.mock.calls.at(-1)[2].legend.uirevision).toBe('b\u0000a');
  });

  it('re-reads a result changed in place when update is called', () => {
    const result = { ...SCATTER, rows: [...ROWS] };
    const widget = mountBaselodeToolUi(element, 'scatter-plot', result);
    result.rows.push({ au: 0.9, cu: 90 });
    widget.update(result);
    const chart = roots[0].renderer.root.findByType(BaselodeScatterPlotToolUI);
    expect(chart.props.rows).toHaveLength(3);
  });

  it('unmounts once, and refuses updates afterwards', () => {
    const widget = mountBaselodeToolUi(element, 'scatter-plot', SCATTER);
    widget.unmount();
    widget.unmount();
    expect(roots[0].unmount).toHaveBeenCalledTimes(1);
    expect(() => widget.update(SCATTER)).toThrow(/unmounted/);
    expect(() => widget.setOptions({ theme: 'dark' })).toThrow(/unmounted/);
  });

  it('rejects a missing element, an unknown kind and bad options', () => {
    expect(() => mountBaselodeToolUi(null, 'scatter-plot', SCATTER)).toThrow(TypeError);
    for (const kind of ['pie-chart', 'constructor', 'toString', undefined]) {
      expect(() => mountBaselodeToolUi(element, kind, SCATTER)).toThrow(/Unknown Baselode Tool UI kind/);
    }
    expect(() => mountBaselodeToolUi(element, 'scatter-plot', SCATTER, { onClick() {} })).toThrow(/Unknown .* mount option: onClick/);
    expect(() => mountBaselodeToolUi(element, 'scatter-plot', SCATTER, { theme: 'blue' })).toThrow(TypeError);
    expect(() => mountBaselodeToolUi(element, 'scatter-plot', SCATTER, { onEvent: 'log' })).toThrow(/onEvent/);
    expect(roots).toHaveLength(0);
  });

  it('exports the event helpers alongside mount', () => {
    expect(typeof mountEntry.describeBaselodeToolUiEvent).toBe('function');
    expect(mountEntry.BASELODE_TOOL_UI_KINDS.SCATTER_PLOT).toBe('scatter-plot');
  });
});
