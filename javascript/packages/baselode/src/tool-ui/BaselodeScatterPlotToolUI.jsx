/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildScatterPlotConfig } from '../viz/scatterViz.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, resolvePlotTemplate, useToolUiTemplate } from './theme.js';

/**
 * React wrapper around :func:`buildScatterPlotConfig`.  Accepts the same
 * options object the config builder takes, with the addition of
 * `rows` / `template` / `height` / `showModeBar` from the tool-UI schema.
 */
export function BaselodeScatterPlotToolUI({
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
}) {
  const [rootRef, resolvedTemplate] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildScatterPlotConfig(rows, {
      xProp,
      yProp,
      colorBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate),
      markerSize,
      markerOpacity,
      log,
      template: resolvePlotTemplate(resolvedTemplate),
    }),
    [rows, xProp, yProp, colorBy, colourMap, markerColor, markerSize, markerOpacity, log, resolvedTemplate],
  );

  return (
    <ToolUiPlotFrame
      rootRef={rootRef}
      kind="scatter"
      template={resolvedTemplate}
      title={title}
      data={data}
      layout={layout}
      height={height}
      showModeBar={showModeBar}
    />
  );
}
