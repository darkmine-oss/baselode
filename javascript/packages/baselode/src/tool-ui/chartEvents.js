/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useMemo, useRef } from 'react';

/**
 * Whether *point* stands for its whole trace rather than one plotted value:
 * a box or violin body. Plotly flags a box body's statistics `hoverOnBox`,
 * with a placeholder point number; a violin forwards no flag, so a violin
 * point counts as one value only when its y is the trace's value at its
 * point number (an outlier), and the body otherwise.
 */
function isTraceBody(point) {
  if (point.hoverOnBox) return true;
  if (point.data?.type !== 'violin') return false;
  const values = point.data.y;
  const number = Number.isInteger(point.pointNumber) ? point.pointNumber : point.pointIndex;
  return !(Array.isArray(values) && Number.isInteger(number) && values[number] === point.y);
}

/**
 * The input-row indexes behind Plotly event *points*. The chart builders put
 * each point's row index in the trace's `customdata` (see `rowIndex`). A
 * histogram bar names its points in `pointNumbers`. A box or violin body
 * (see isTraceBody) or a point that names none stands for every row of its
 * trace.
 * Sorted, without duplicates.
 */
export function rowIndexesFromPlotlyPoints(points) {
  const indexes = new Set();
  // A click can return a box or violin body together with an outlier of the
  // same trace: the outlier is what was clicked.
  const pointed = new Set();
  for (const point of points || []) {
    if (point?.data && !isTraceBody(point)) pointed.add(point.data);
  }
  for (const point of points || []) {
    const customdata = point?.data?.customdata;
    if (!Array.isArray(customdata)) continue;
    if (pointed.has(point.data) && isTraceBody(point)) continue;
    let numbers;
    if (isTraceBody(point)) numbers = customdata.map((_, index) => index);
    else if (Array.isArray(point.pointNumbers)) numbers = point.pointNumbers;
    else if (Number.isInteger(point.pointNumber)) numbers = [point.pointNumber];
    else if (Number.isInteger(point.pointIndex)) numbers = [point.pointIndex];
    else numbers = customdata.map((_, index) => index);
    for (const number of numbers) {
      const index = customdata[number];
      if (Number.isInteger(index)) indexes.add(index);
    }
  }
  return [...indexes].sort((a, b) => a - b);
}

/**
 * Row identities for a Tool UI chart's click and selection callbacks.
 *
 * Returns `chartRows` (the rows to build the chart from: *rows*, with a copy
 * of any row object repeated in it, so each position keeps its own index),
 * `rowIndex` (chart row -> its index in *rows*, for the chart builder; null
 * without callbacks, so the figure is unchanged), `events` (Plotly event
 * handlers for `usePlotlyChart`), `selectable` (true with a selection
 * callback, so the frame shows the mode bar's select tools) and `clickable`
 * (true with a click callback, so the frame hovers the closest point: the
 * templates' unified hover would report every point at the clicked x). `onPointClick`
 * receives `{ rowIndexes, rows, trace }`, with `trace` null when the click
 * covers several series (a unified-hover click on a stacked bar);
 * `onSelectionChange` receives `{ rowIndexes, rows }`, empty when cleared.
 */
export function useChartRowEvents(rows, { onPointClick, onSelectionChange } = {}) {
  const callbacks = useRef({});
  callbacks.current = { onPointClick, onSelectionChange };
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const wanted = Boolean(onPointClick || onSelectionChange);

  const { chartRows, rowIndex } = useMemo(() => {
    if (!wanted) return { chartRows: rows, rowIndex: null };
    const positions = new Map();
    const copies = (rows || []).map((row, index) => {
      const own = row && typeof row === 'object' && positions.has(row) ? { ...row } : row;
      if (own && typeof own === 'object') positions.set(own, index);
      return own;
    });
    return { chartRows: copies, rowIndex: (row) => positions.get(row) };
  }, [rows, wanted]);

  const events = useMemo(() => {
    if (!wanted) return null;
    const pick = (indexes) => indexes.map((index) => rowsRef.current?.[index]);
    return {
      plotly_click: (event) => {
        const indexes = rowIndexesFromPlotlyPoints(event?.points);
        if (!indexes.length) return;
        const traces = new Set(event.points.map((point) => point?.data?.name ?? null));
        callbacks.current.onPointClick?.({
          rowIndexes: indexes,
          rows: pick(indexes),
          trace: traces.size === 1 ? [...traces][0] : null,
        });
      },
      plotly_selected: (event) => {
        const indexes = rowIndexesFromPlotlyPoints(event?.points);
        callbacks.current.onSelectionChange?.({ rowIndexes: indexes, rows: pick(indexes) });
      },
      plotly_deselect: () => {
        callbacks.current.onSelectionChange?.({ rowIndexes: [], rows: [] });
      },
    };
  }, [wanted]);

  return {
    chartRows,
    rowIndex,
    events,
    selectable: Boolean(onSelectionChange),
    clickable: Boolean(onPointClick),
  };
}
