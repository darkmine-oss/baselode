/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildViolinPlotConfig } from '../viz/violinPlotViz.js';
import { useChartRowEvents } from './chartEvents.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, toolUiPlotTemplate, useToolUiTemplate } from './theme.js';

export function BaselodeViolinPlotToolUI({
  id,
  rows = [],
  prop,
  groupBy,
  colourMap,
  markerColor,
  showBox,
  showMeanLine,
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
    () => buildViolinPlotConfig(chartRows, {
      prop,
      groupBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate, palette),
      showBox,
      showMeanLine,
      log,
      template: toolUiPlotTemplate(resolvedTemplate, palette),
      rowIndex,
    }),
    [chartRows, prop, groupBy, colourMap, markerColor, showBox, showMeanLine, log, resolvedTemplate, palette, rowIndex],
  );

  return (
    <ToolUiPlotFrame
      uiRevision={id}
      rootRef={rootRef}
      kind="violin"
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
