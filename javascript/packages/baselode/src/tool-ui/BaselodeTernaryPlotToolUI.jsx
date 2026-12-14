/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildTernaryPlotConfig } from '../viz/ternaryPlotViz.js';
import { PlotlyChart } from './PlotlyChart.jsx';
import { resolvePlotTemplate } from './theme.js';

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
  const { data, layout } = useMemo(
    () => buildTernaryPlotConfig(rows, {
      aProp,
      bProp,
      cProp,
      colorBy,
      colourMap,
      markerColor,
      markerSize,
      markerOpacity,
      title,
      template: resolvePlotTemplate(template),
    }),
    [rows, aProp, bProp, cProp, colorBy, colourMap, markerColor, markerSize, markerOpacity, title, template],
  );

  return <PlotlyChart data={data} layout={layout} height={height} showModeBar={showModeBar} />;
}
