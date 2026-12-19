/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createElement } from 'react';
import { act, create as createTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('plotly.js-dist-min', () => ({
  default: {
    react: vi.fn(() => Promise.resolve()),
    purge: vi.fn(),
    Plots: { resize: vi.fn() },
  },
}));

// WebGL is unavailable here: a stand-in scene keeps the click handlers.
const scenes = [];
vi.mock('../src/viz/baselode3dScene.js', () => ({
  default: class {
    constructor() {
      scenes.push(this);
      return new Proxy(this, {
        get: (target, key) => (key in target ? target[key] : () => {}),
      });
    }

    setDrillholeClickHandler(handler) { this.holeHandler = handler; }

    setBlockClickHandler(handler) { this.blockHandler = handler; }
  },
}));

import Plotly from 'plotly.js-dist-min';
import { rowIndexesFromPlotlyPoints } from '../src/tool-ui/chartEvents.js';
import { BASELODE_TOOL_UI_EVENT_TYPES, describeBaselodeToolUiEvent } from '../src/tool-ui/events.js';
import { BASELODE_TOOL_UI_SCHEMA_CONTRACTS } from '../src/tool-ui/contractCore.js';
import { buildScatterPlotConfig } from '../src/viz/scatterViz.js';
import { buildHistogramPlotConfig } from '../src/viz/histogramViz.js';
import { buildBoxPlotConfig } from '../src/viz/boxPlotViz.js';
import { buildViolinPlotConfig } from '../src/viz/violinPlotViz.js';
import { buildTernaryPlotConfig } from '../src/viz/ternaryPlotViz.js';
import { BaselodeScatterPlotToolUI } from '../src/tool-ui/BaselodeScatterPlotToolUI.jsx';
import { BaselodeHistogramPlotToolUI } from '../src/tool-ui/BaselodeHistogramPlotToolUI.jsx';
import { Baselode3DSceneToolUI } from '../src/tool-ui/Baselode3DSceneToolUI.jsx';
import { createBaselodeAssistantToolRenderer } from '../src/assistant-ui/index.jsx';
import * as toolUi from '../src/tool-ui/index.js';
import * as registry from '../src/tool-ui/registry-entry.js';
import * as contracts from '../src/tool-ui/contracts-entry.js';
import * as assistantUi from '../src/assistant-ui/index.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ROWS = [
  { au: 0.1, cu: 10, zn: 5, type: 'soil' },
  { au: 'n/a', cu: 20, zn: 5, type: 'soil' },
  { au: 0.4, cu: 40, zn: 9, type: 'rock' },
  { au: 0.2, cu: 15, zn: 3, type: 'soil' },
];
const rowIndex = (row) => ROWS.indexOf(row);

afterEach(() => {
  scenes.length = 0;
  Plotly.react.mockClear();
});

describe('row indexes on chart points', () => {
  it('maps each point back to its input row, after grouping and skipped rows', () => {
    const grouped = buildScatterPlotConfig(ROWS, { xProp: 'au', yProp: 'cu', colorBy: 'type', rowIndex });
    expect(grouped.data.map((trace) => trace.customdata)).toEqual([[0, 3], [2]]);
    const plain = buildScatterPlotConfig(ROWS, { xProp: 'au', yProp: 'cu', rowIndex });
    expect(plain.data[0].customdata).toEqual([0, 2, 3]);
    expect(buildHistogramPlotConfig(ROWS, { prop: 'au', groupBy: 'type', rowIndex }).data
      .map((trace) => trace.customdata)).toEqual([[0, 3], [2]]);
    expect(buildHistogramPlotConfig(ROWS, { prop: 'au', rowIndex }).data[0].customdata).toEqual([0, 2, 3]);
    expect(buildBoxPlotConfig(ROWS, { prop: 'au', groupBy: 'type', rowIndex }).data
      .map((trace) => trace.customdata)).toEqual([[0, 3], [2]]);
    expect(buildViolinPlotConfig(ROWS, { prop: 'au', rowIndex }).data[0].customdata).toEqual([0, 2, 3]);
    expect(buildTernaryPlotConfig(ROWS, { aProp: 'au', bProp: 'cu', cProp: 'zn', colorBy: 'type', rowIndex }).data
      .map((trace) => trace.customdata)).toEqual([[0, 3], [2]]);
  });

  it('keeps each position of a row object repeated in rows', async () => {
    const container = plotContainer();
    const onSelectionChange = vi.fn();
    const sample = { au: 1, cu: 2 };
    await renderChart(
      <BaselodeScatterPlotToolUI rows={[sample, sample]} xProp="au" yProp="cu" onSelectionChange={onSelectionChange} />,
      container,
    );
    const [, data] = Plotly.react.mock.calls.at(-1);
    expect(data[0].customdata).toEqual([0, 1]);
    container.emit('plotly_selected', { points: [{ data: data[0], pointNumber: 0 }, { data: data[0], pointNumber: 1 }] });
    expect(onSelectionChange).toHaveBeenCalledWith({ rowIndexes: [0, 1], rows: [sample, sample] });
  });

  it('leaves the figure unchanged without rowIndex', () => {
    const { data } = buildScatterPlotConfig(ROWS, { xProp: 'au', yProp: 'cu' });
    expect(data[0]).not.toHaveProperty('customdata');
  });

  it('reads Plotly event points', () => {
    const trace = { customdata: [4, 7, 9] };
    expect(rowIndexesFromPlotlyPoints([{ data: trace, pointNumber: 1 }])).toEqual([7]);
    expect(rowIndexesFromPlotlyPoints([{ data: trace, pointIndex: 2 }])).toEqual([9]);
    // A histogram bar lists its points; duplicates collapse and sort.
    expect(rowIndexesFromPlotlyPoints([
      { data: trace, pointNumbers: [2, 0] },
      { data: trace, pointNumber: 0 },
    ])).toEqual([4, 9]);
    // A box body names no point: it stands for every row of its trace.
    expect(rowIndexesFromPlotlyPoints([{ data: trace }])).toEqual([4, 7, 9]);
    // Plotly reports a box body's statistics with a placeholder point number.
    expect(rowIndexesFromPlotlyPoints([{ data: trace, pointNumber: 0, hoverOnBox: true }])).toEqual([4, 7, 9]);
    // A violin forwards no flag: a point is an outlier only when its y is the
    // trace's value at its point number; otherwise it is the violin body.
    const violin = { type: 'violin', y: [0.1, 0.2, 5], customdata: [4, 7, 9] };
    expect(rowIndexesFromPlotlyPoints([{ data: violin, pointNumber: 2, y: 5 }])).toEqual([9]);
    expect(rowIndexesFromPlotlyPoints([{ data: violin, pointNumber: 0, y: 0.15 }])).toEqual([4, 7, 9]);
    // A violin body comes as several statistics sharing a placeholder point
    // number, even when one of them equals the trace's first value.
    expect(rowIndexesFromPlotlyPoints([
      { data: violin, pointNumber: 0, y: 0.1 },
      { data: violin, pointNumber: 0, y: 0.2 },
      { data: violin, pointNumber: 0, y: 5 },
    ])).toEqual([4, 7, 9]);
    // With an outlier among them, the outlier is what was clicked.
    expect(rowIndexesFromPlotlyPoints([
      { data: violin, pointNumber: 0, y: 0.1 },
      { data: violin, pointNumber: 0, y: 0.15 },
      { data: violin, pointNumber: 2, y: 5 },
    ])).toEqual([9]);
    // An outlier returned with its body's statistics is what was clicked.
    expect(rowIndexesFromPlotlyPoints([
      { data: trace, pointNumber: 0, hoverOnBox: true },
      { data: trace, pointNumber: 2 },
    ])).toEqual([9]);
    expect(rowIndexesFromPlotlyPoints([{ data: {}, pointNumber: 0 }])).toEqual([]);
    expect(rowIndexesFromPlotlyPoints(undefined)).toEqual([]);
  });
});

/** A chart container that keeps Plotly's event listeners. */
function plotContainer() {
  const listeners = {};
  return {
    listeners,
    on: vi.fn((name, fn) => { (listeners[name] ||= []).push(fn); }),
    removeListener: vi.fn((name, fn) => {
      listeners[name] = (listeners[name] || []).filter((f) => f !== fn);
    }),
    emit: (name, data) => (listeners[name] || []).forEach((fn) => fn(data)),
  };
}

async function renderChart(element, container) {
  let renderer;
  await act(async () => {
    renderer = createTestRenderer(element, { createNodeMock: () => container });
  });
  return renderer;
}

describe('chart click and selection callbacks', () => {
  it('reports clicked and selected rows', async () => {
    const container = plotContainer();
    const onPointClick = vi.fn();
    const onSelectionChange = vi.fn();
    await renderChart(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" colorBy="type"
        onPointClick={onPointClick} onSelectionChange={onSelectionChange} />,
      container,
    );
    const [, data] = Plotly.react.mock.calls.at(-1);
    container.emit('plotly_click', { points: [{ data: data[0], pointNumber: 1 }] });
    expect(onPointClick).toHaveBeenCalledWith({ rowIndexes: [3], rows: [ROWS[3]], trace: 'soil' });

    container.emit('plotly_selected', { points: [
      { data: data[0], pointNumber: 0 }, { data: data[1], pointNumber: 0 },
    ] });
    expect(onSelectionChange).toHaveBeenLastCalledWith({ rowIndexes: [0, 2], rows: [ROWS[0], ROWS[2]] });
    // A plain click with a select tool active sends no data: nothing changed.
    const calls = onSelectionChange.mock.calls.length;
    container.emit('plotly_selected', undefined);
    expect(onSelectionChange).toHaveBeenCalledTimes(calls);
    container.emit('plotly_deselect');
    expect(onSelectionChange).toHaveBeenLastCalledWith({ rowIndexes: [], rows: [] });
    container.emit('plotly_selected', { points: [] });
    expect(onSelectionChange).toHaveBeenCalledTimes(calls + 2);
  });

  it('reports the rows of a clicked histogram bar', async () => {
    const container = plotContainer();
    const onPointClick = vi.fn();
    await renderChart(<BaselodeHistogramPlotToolUI rows={ROWS} prop="au" onPointClick={onPointClick} />, container);
    const [, data] = Plotly.react.mock.calls.at(-1);
    container.emit('plotly_click', { points: [{ data: data[0], pointNumbers: [0, 2] }] });
    expect(onPointClick).toHaveBeenCalledWith({ rowIndexes: [0, 3], rows: [ROWS[0], ROWS[3]], trace: 'au' });
  });

  it('names no series when a click covers several (unified hover on stacked bars)', async () => {
    const container = plotContainer();
    const onPointClick = vi.fn();
    await renderChart(
      <BaselodeHistogramPlotToolUI rows={ROWS} prop="au" groupBy="type" onPointClick={onPointClick} />, container,
    );
    const [, data] = Plotly.react.mock.calls.at(-1);
    container.emit('plotly_click', { points: [
      { data: data[0], pointNumbers: [0] }, { data: data[1], pointNumbers: [0] },
    ] });
    expect(onPointClick).toHaveBeenCalledWith({ rowIndexes: [0, 2], rows: [ROWS[0], ROWS[2]], trace: null });
  });

  it('hovers the closest point only when clicks are listened for', async () => {
    const container = plotContainer();
    await renderChart(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" onPointClick={vi.fn()} />, container);
    expect(Plotly.react.mock.calls.at(-1)[2].hovermode).toBe('closest');
    await renderChart(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" onSelectionChange={vi.fn()} />, container);
    expect(Plotly.react.mock.calls.at(-1)[2].hovermode).toBeUndefined(); // the template's unified hover
  });

  it('shows the select tools only when selections are listened for', async () => {
    const container = plotContainer();
    await renderChart(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" onSelectionChange={vi.fn()} />, container,
    );
    expect(Plotly.react.mock.calls.at(-1)[2].modebar.remove).toEqual(['autoScale2d']);
    await renderChart(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" onPointClick={vi.fn()} />, container);
    expect(Plotly.react.mock.calls.at(-1)[2].modebar).toBeUndefined();
  });

  it('keeps one listener per event across redraws, calling the latest callback', async () => {
    const container = plotContainer();
    const first = vi.fn();
    const second = vi.fn();
    const renderer = await renderChart(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" onPointClick={first} />, container,
    );
    await act(async () => {
      renderer.update(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" markerSize={9} onPointClick={second} />);
    });
    expect(container.listeners.plotly_click).toHaveLength(1);
    const [, data] = Plotly.react.mock.calls.at(-1);
    container.emit('plotly_click', { points: [{ data: data[0], pointNumber: 0 }] });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('binds nothing and adds no customdata without callbacks', async () => {
    const container = plotContainer();
    await renderChart(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" />, container);
    const [, data] = Plotly.react.mock.calls.at(-1);
    expect(data[0]).not.toHaveProperty('customdata');
    expect(container.on).not.toHaveBeenCalled();
  });
});

describe('3D scene click callbacks', () => {
  it('reports hole, structure and block clicks', async () => {
    const onHoleClick = vi.fn();
    const onStructureClick = vi.fn();
    const onBlockClick = vi.fn();
    await act(async () => {
      createTestRenderer(
        <Baselode3DSceneToolUI id="scene" onHoleClick={onHoleClick}
          onStructureClick={onStructureClick} onBlockClick={onBlockClick} />,
        { createNodeMock: () => ({ getContext: () => null }) },
      );
    });
    const scene = scenes.at(-1);
    scene.holeHandler({ holeId: 'DH1', project: 'P', md: 42.5, point: { x: 1, y: 2, z: 3 } });
    expect(onHoleClick).toHaveBeenCalledWith({ holeId: 'DH1', project: 'P', md: 42.5, point: { x: 1, y: 2, z: 3 } });
    scene.holeHandler({ type: 'structure', hole_id: 'DH1', depth: 10, dip: 45, azimuth: 120, structure_type: 'joint' });
    expect(onStructureClick).toHaveBeenCalledWith({ hole_id: 'DH1', depth: 10, dip: 45, azimuth: 120, structure_type: 'joint' });
    expect(onHoleClick).toHaveBeenCalledTimes(1);
    scene.blockHandler({ x: 1, y: 2, z: 3, grade: 0.5 });
    expect(onBlockClick).toHaveBeenCalledWith({ block: { x: 1, y: 2, z: 3, grade: 0.5 } });
  });

  it('ignores clicks without callbacks', async () => {
    await act(async () => {
      createTestRenderer(<Baselode3DSceneToolUI id="scene" />, { createNodeMock: () => ({ getContext: () => null }) });
    });
    expect(() => scenes.at(-1).holeHandler({ holeId: 'DH1' })).not.toThrow();
    expect(() => scenes.at(-1).blockHandler({ x: 1 })).not.toThrow();
  });
});

describe('Tool UI events through the assistant-ui toolkit', () => {
  it('reports chart and 3D clicks to onEvent with their types', async () => {
    const onEvent = vi.fn();
    const Renderer = createBaselodeAssistantToolRenderer('scatter-plot', { onEvent });
    let rendered;
    await act(async () => {
      rendered = createTestRenderer(createElement(Renderer, {
        type: 'tool-call', toolCallId: 'call-7', toolName: 'plot_assays', args: {}, argsText: '{}',
        status: { type: 'complete' },
        result: { id: 'scatter', rows: ROWS, xProp: 'au', yProp: 'cu' },
      }), { createNodeMock: () => plotContainer() });
    });
    const chart = rendered.root.findByType(BaselodeScatterPlotToolUI);
    chart.props.onSelectionChange({ rowIndexes: [0], rows: [ROWS[0]] });
    expect(onEvent).toHaveBeenCalledWith({
      type: 'selection-change', kind: 'scatter-plot', toolName: 'plot_assays', toolCallId: 'call-7',
      payload: { rowIndexes: [0], rows: [ROWS[0]] },
    });
  });

  it('lists the callbacks in each contract', () => {
    expect(BASELODE_TOOL_UI_SCHEMA_CONTRACTS['3d-scene'].callbacks)
      .toEqual(['onHoleClick', 'onStructureClick', 'onBlockClick']);
    for (const kind of ['scatter-plot', 'histogram-plot', 'ternary-plot']) {
      expect(BASELODE_TOOL_UI_SCHEMA_CONTRACTS[kind].callbacks).toEqual(['onPointClick', 'onSelectionChange']);
    }
    for (const kind of ['box-plot', 'violin-plot']) {
      expect(BASELODE_TOOL_UI_SCHEMA_CONTRACTS[kind].callbacks).toEqual(['onPointClick']);
    }
    for (const contract of Object.values(BASELODE_TOOL_UI_SCHEMA_CONTRACTS)) {
      for (const callback of contract.callbacks) expect(BASELODE_TOOL_UI_EVENT_TYPES[callback]).toBeTruthy();
    }
  });

  it('exports the event helpers from every Tool UI entry point', () => {
    for (const entry of [toolUi, registry, contracts, assistantUi]) {
      expect(entry.describeBaselodeToolUiEvent).toBe(describeBaselodeToolUiEvent);
      expect(entry.BASELODE_TOOL_UI_EVENT_TYPES).toBe(BASELODE_TOOL_UI_EVENT_TYPES);
    }
  });
});

describe('describeBaselodeToolUiEvent', () => {
  const describe_ = (type, payload, extra = {}) => describeBaselodeToolUiEvent({ type, payload, ...extra });

  it('describes each event type in one sentence', () => {
    expect(describe_('hole-click', { holeId: 'DH1', md: 42.456 }))
      .toBe('The user clicked drillhole DH1 at 42.46 m measured depth.');
    expect(describe_('hole-click', { holeId: 7, md: null })).toBe('The user clicked drillhole 7.');
    expect(describe_('hole-click', { holeId: 12.345 })).toBe('The user clicked drillhole 12.345.');
    expect(describe_('structure-click', { hole_id: 0.123456 }))
      .toBe('The user clicked a structural measurement on drillhole 0.123456.');
    expect(describe_('structure-click', { hole_id: 'DH1', structure_type: 'joint', depth: 10, dip: 45, azimuth: 120 }))
      .toBe('The user clicked a structural measurement on drillhole DH1 (joint, at 10 m, dip 45°, azimuth 120°).');
    expect(describe_('block-click', { block: { x: 1, y: 2, z: 3, dx: 5, grade: 0.5, _internal: 1 } }))
      .toBe('The user clicked a block-model block (at (1, 2, 3), grade 0.5).');
    expect(describe_('point-click', { rowIndexes: [3], trace: 'soil' }, { kind: 'scatter-plot' }))
      .toBe('The user clicked row 3 of the scatter-plot data (series soil).');
    expect(describe_('selection-change', { rowIndexes: [0, 1, 2, 3, 4, 5, 6] }, { kind: 'box-plot' }))
      .toBe('The user selected 7 rows of the box-plot data: rows 0, 1, 2, 3, 4 and 2 more.');
    expect(describe_('selection-change', { rowIndexes: [] }, { kind: 'box-plot' }))
      .toBe('The user cleared the selection in the box-plot.');
    expect(describe_('interval-click', { property: 'Au_ppm', from: 1.234, to: 2.5, value: 0.003 }))
      .toBe('The user clicked the Au_ppm interval from 1.23 m to 2.5 m (value 0.003).');
    expect(describe_('block-click', { block: { x: 512345.678, y: 2, z: 3, au: 0.00812, tonnes: 123456.7 } }))
      .toBe('The user clicked a block-model block (at (512345.68, 2, 3), au 0.00812, tonnes 123456.7).');
    expect(describe_('interval-click', { property: 'lith', from: 1, to: 2.5, value: 'BIF' }))
      .toBe('The user clicked the lith interval from 1 m to 2.5 m (value BIF).');
    expect(describe_('interval-click', { property: 'lith', from: 1, to: 2.5, value: 'BIF', holeId: 'DH2' }))
      .toBe('The user clicked the lith interval on hole DH2 from 1 m to 2.5 m (value BIF).');
    expect(describe_('depth-range-change', { depthRange: [10, 20] }))
      .toBe('The user zoomed the strip log to 10 m–20 m.');
    expect(describe_('property-change', { property: 'cu' })).toBe('The user switched a strip-log track to cu.');
    expect(describe_('view-change', { palette: 'viridis' })).toBe('The user changed the raster display (palette viridis).');
  });

  it('returns null for events it cannot describe', () => {
    expect(describe_('point-click', { rowIndexes: [] })).toBeNull();
    expect(describe_('unknown', {})).toBeNull();
    expect(describeBaselodeToolUiEvent(null)).toBeNull();
  });
});
