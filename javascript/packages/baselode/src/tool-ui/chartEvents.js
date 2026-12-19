/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useMemo, useRef } from 'react';

/**
 * The input-row indexes behind Plotly event *points*. The chart builders put
 * each point's row index in the trace's `customdata` (see `rowIndex`). A
 * histogram bar names its points in `pointNumbers`. A box or violin body
 * (Plotly flags its statistics `hoverOnBox`, with a placeholder point
 * number) or a point that names none stands for every row of its trace.
 * Sorted, without duplicates.
 */
export function rowIndexesFromPlotlyPoints(points) {
  const indexes = new Set();
  for (const point of points || []) {
    const customdata = point?.data?.customdata;
    if (!Array.isArray(customdata)) continue;
    let numbers;
    if (point.hoverOnBox) numbers = customdata.map((_, index) => index);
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
 * Returns `rowIndex` (row -> its index in *rows*, for the chart builder; null
 * without callbacks, so the figure is unchanged) and `events` (Plotly event
 * handlers for `usePlotlyChart`), and `selectable` (true with a selection
 * callback, so the frame shows the mode bar's select tools). `onPointClick`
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

  const rowIndex = useMemo(() => {
    if (!wanted) return null;
    const positions = new Map();
    (rows || []).forEach((row, index) => {
      if (row && typeof row === 'object' && !positions.has(row)) positions.set(row, index);
    });
    return (row) => positions.get(row);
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

  return { rowIndex, events, selectable: Boolean(onSelectionChange) };
}
