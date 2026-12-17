/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildHistogramPlotConfig } from '../viz/histogramViz.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, resolvePlotTemplate, useToolUiTemplate } from './theme.js';

export function BaselodeHistogramPlotToolUI({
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
}) {
  const [rootRef, resolvedTemplate] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildHistogramPlotConfig(rows, {
      prop,
      groupBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate),
      bins,
      opacity,
      log,
      template: resolvePlotTemplate(resolvedTemplate),
    }),
    [rows, prop, groupBy, colourMap, markerColor, bins, opacity, log, resolvedTemplate],
  );

  return (
    <ToolUiPlotFrame
      rootRef={rootRef}
      kind="histogram"
      template={resolvedTemplate}
      title={title}
      data={data}
      layout={layout}
      height={height}
      showModeBar={showModeBar}
    />
  );
}
