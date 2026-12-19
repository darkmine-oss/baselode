/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildViolinPlotConfig } from '../viz/violinPlotViz.js';
import { useChartRowEvents } from './chartEvents.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, resolvePlotTemplate, useToolUiTemplate } from './theme.js';

export function BaselodeViolinPlotToolUI({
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
  onSelectionChange,
}) {
  const { chartRows, rowIndex, events, selectable } = useChartRowEvents(rows, { onPointClick, onSelectionChange });
  const [rootRef, resolvedTemplate] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildViolinPlotConfig(chartRows, {
      prop,
      groupBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate),
      showBox,
      showMeanLine,
      log,
      template: resolvePlotTemplate(resolvedTemplate),
      rowIndex,
    }),
    [chartRows, prop, groupBy, colourMap, markerColor, showBox, showMeanLine, log, resolvedTemplate, rowIndex],
  );

  return (
    <ToolUiPlotFrame
      rootRef={rootRef}
      kind="violin"
      template={resolvedTemplate}
      title={title}
      data={data}
      layout={layout}
      height={height}
      showModeBar={showModeBar}
      events={events}
      selectable={selectable}
    />
  );
}
