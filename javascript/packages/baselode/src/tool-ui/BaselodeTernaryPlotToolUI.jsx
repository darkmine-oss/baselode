/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildTernaryPlotConfig } from '../viz/ternaryPlotViz.js';
import { useChartRowEvents } from './chartEvents.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, resolvePlotTemplate, useToolUiTemplate } from './theme.js';

export function BaselodeTernaryPlotToolUI({
  id,
  rows = [],
  aProp,
  bProp,
  cProp,
  colorBy,
  colourMap,
  markerColor,
  markerSize,
  markerOpacity,
  title,
  template,
  height = 520,
  showModeBar = false,
  onPointClick,
  onSelectionChange,
}) {
  const { chartRows, rowIndex, events, selectable, clickable } = useChartRowEvents(rows, { onPointClick, onSelectionChange });
  const [rootRef, resolvedTemplate] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildTernaryPlotConfig(chartRows, {
      aProp,
      bProp,
      cProp,
      colorBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate),
      markerSize,
      markerOpacity,
      template: resolvePlotTemplate(resolvedTemplate),
      rowIndex,
    }),
    [chartRows, aProp, bProp, cProp, colorBy, colourMap, markerColor, markerSize, markerOpacity, resolvedTemplate, rowIndex],
  );

  return (
    <ToolUiPlotFrame
      uiRevision={id}
      rootRef={rootRef}
      kind="ternary"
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
