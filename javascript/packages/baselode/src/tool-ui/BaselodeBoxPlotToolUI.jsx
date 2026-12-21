/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildBoxPlotConfig } from '../viz/boxPlotViz.js';
import { useChartRowEvents } from './chartEvents.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, toolUiPlotTemplate, useToolUiTemplate } from './theme.js';

export function BaselodeBoxPlotToolUI({
  id,
  rows = [],
  prop,
  groupBy,
  colourMap,
  markerColor,
  showOutliers,
  log,
  title,
  template,
  height = 420,
  showModeBar = false,
  onPointClick,
}) {
  // Clicks only: Plotly selects box and violin points only when every point is drawn.
  const { chartRows, rowIndex, events, clickable } = useChartRowEvents(rows, { onPointClick });
  const [rootRef, resolvedTemplate, palette] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildBoxPlotConfig(chartRows, {
      prop,
      groupBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate, palette),
      showOutliers,
      log,
      template: toolUiPlotTemplate(resolvedTemplate, palette),
      rowIndex,
    }),
    [chartRows, prop, groupBy, colourMap, markerColor, showOutliers, log, resolvedTemplate, palette, rowIndex],
  );

  return (
    <ToolUiPlotFrame
      uiRevision={id}
      rootRef={rootRef}
      kind="box"
      template={resolvedTemplate}
      ready={palette != null}
      title={title}
      data={data}
      layout={layout}
      height={height}
      showModeBar={showModeBar}
      events={events}
      clickable={clickable}
    />
  );
}
