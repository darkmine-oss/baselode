/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildHistogramPlotConfig } from '../viz/histogramViz.js';
import { useChartRowEvents } from './chartEvents.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, resolvePlotTemplate, useToolUiTemplate } from './theme.js';

export function BaselodeHistogramPlotToolUI({
  id,
  rows = [],
  prop,
  groupBy,
  colourMap,
  markerColor,
  bins,
  opacity,
  log,
  title,
  template,
  height = 420,
  showModeBar = false,
  onPointClick,
  onSelectionChange,
}) {
  const { chartRows, rowIndex, events, selectable, clickable } = useChartRowEvents(rows, { onPointClick, onSelectionChange });
  const [rootRef, resolvedTemplate] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildHistogramPlotConfig(chartRows, {
      prop,
      groupBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate),
      bins,
      opacity,
      log,
      template: resolvePlotTemplate(resolvedTemplate),
      rowIndex,
    }),
    [chartRows, prop, groupBy, colourMap, markerColor, bins, opacity, log, resolvedTemplate, rowIndex],
  );

  return (
    <ToolUiPlotFrame
      uiRevision={id}
      rootRef={rootRef}
      kind="histogram"
      template={resolvedTemplate}
      title={title}
      data={data}
      layout={layout}
      height={height}
      showModeBar={showModeBar}
      events={events}
      selectable={selectable}
      clickable={clickable}
    />
  );
}
