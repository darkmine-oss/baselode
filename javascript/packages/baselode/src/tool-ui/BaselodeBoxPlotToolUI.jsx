/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildBoxPlotConfig } from '../viz/boxPlotViz.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, resolvePlotTemplate, useToolUiTemplate } from './theme.js';

export function BaselodeBoxPlotToolUI({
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
}) {
  const [rootRef, resolvedTemplate] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildBoxPlotConfig(rows, {
      prop,
      groupBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate),
      showOutliers,
      log,
      template: resolvePlotTemplate(resolvedTemplate),
    }),
    [rows, prop, groupBy, colourMap, markerColor, showOutliers, log, resolvedTemplate],
  );

  return (
    <ToolUiPlotFrame
      rootRef={rootRef}
      kind="box"
      template={resolvedTemplate}
      title={title}
      data={data}
      layout={layout}
      height={height}
      showModeBar={showModeBar}
    />
  );
}
