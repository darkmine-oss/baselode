/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildTernaryPlotConfig } from '../viz/ternaryPlotViz.js';
import { ToolUiPlotFrame } from './ToolUiPlotFrame.jsx';
import { defaultMarkerColour, resolvePlotTemplate, useToolUiTemplate } from './theme.js';

export function BaselodeTernaryPlotToolUI({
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
}) {
  const [rootRef, resolvedTemplate] = useToolUiTemplate(template);
  const { data, layout } = useMemo(
    () => buildTernaryPlotConfig(rows, {
      aProp,
      bProp,
      cProp,
      colorBy,
      colourMap,
      markerColor: markerColor ?? defaultMarkerColour(resolvedTemplate),
      markerSize,
      markerOpacity,
      template: resolvePlotTemplate(resolvedTemplate),
    }),
    [rows, aProp, bProp, cProp, colorBy, colourMap, markerColor, markerSize, markerOpacity, resolvedTemplate],
  );

  return (
    <ToolUiPlotFrame
      rootRef={rootRef}
      kind="ternary"
      template={resolvedTemplate}
      title={title}
      data={data}
      layout={layout}
      height={height}
      showModeBar={showModeBar}
    />
  );
}
