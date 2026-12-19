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

  it('sets the theme only when asked', () => {
    const widget = mountBaselodeToolUi(element, 'scatter-plot', SCATTER);
    const [root] = roots;
    expect(root.renderer.root.findAllByType(BaselodeToolUiThemeProvider)).toHaveLength(0);
    widget.update(SCATTER, { theme: 'dark' });
    expect(root.renderer.root.findByType(BaselodeToolUiThemeProvider).props.theme).toBe('dark');
  });

  it('unmounts once, and refuses updates afterwards', () => {
    const widget = mountBaselodeToolUi(element, 'scatter-plot', SCATTER);
    widget.unmount();
    widget.unmount();
    expect(roots[0].unmount).toHaveBeenCalledTimes(1);
    expect(() => widget.update(SCATTER)).toThrow(/unmounted/);
  });

  it('rejects a missing element, an unknown kind and bad options', () => {
    expect(() => mountBaselodeToolUi(null, 'scatter-plot', SCATTER)).toThrow(TypeError);
    expect(() => mountBaselodeToolUi(element, 'pie-chart', SCATTER)).toThrow(/Unknown Baselode Tool UI kind/);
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
