/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildScatterPlotConfig } from '../viz/scatterViz.js';
import { useChartRowEvents } from './chartEvents.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, toolUiPlotTemplate, useToolUiTemplate } from './theme.js';

/**
 * React wrapper around :func:`buildScatterPlotConfig`.  Accepts the same
 * options object the config builder takes, with the addition of
 * `rows` / `template` / `height` / `showModeBar` from the tool-UI schema.
 */
export function BaselodeScatterPlotToolUI({
  id,
  rows = [],
  xProp,
  yProp,
  colorBy,
  colourMap,
  markerColor,
  markerSize,
  markerOpacity,
  log,
  title,
  template,
  height = 480,
  showModeBar = false,
  onPointClick,
  onSelectionChange,
}) {
  const { chartRows, rowIndex, events, selectable, clickable } = useChartRowEvents(rows, { onPointClick, onSelectionChange });
  const [rootRef, resolvedTemplate, palette] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildScatterPlotConfig(chartRows, {
      xProp,
      yProp,
      colorBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate, palette),
      markerSize,
      markerOpacity,
      log,
      template: toolUiPlotTemplate(resolvedTemplate, palette),
      rowIndex,
    }),
    [chartRows, xProp, yProp, colorBy, colourMap, markerColor, markerSize, markerOpacity, log, resolvedTemplate, palette, rowIndex],
  );

  return (
    <ToolUiPlotFrame
      uiRevision={id}
      rootRef={rootRef}
      kind="scatter"
      template={resolvedTemplate}
      ready={palette != null}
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
