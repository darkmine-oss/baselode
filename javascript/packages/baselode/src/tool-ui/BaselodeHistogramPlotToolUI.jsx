/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildHistogramPlotConfig } from '../viz/histogramViz.js';
import { PlotlyChart } from './PlotlyChart.jsx';
import { resolvePlotTemplate } from './theme.js';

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
  const { data, layout } = useMemo(
    () => buildHistogramPlotConfig(rows, {
      prop,
      groupBy,
      colourMap,
      markerColor,
      bins,
      opacity,
      log,
      title,
      template: resolvePlotTemplate(template),
    }),
    [rows, prop, groupBy, colourMap, markerColor, bins, opacity, log, title, template],
  );

  return <PlotlyChart data={data} layout={layout} height={height} showModeBar={showModeBar} />;
}
