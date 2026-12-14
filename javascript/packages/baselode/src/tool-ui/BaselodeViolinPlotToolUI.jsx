/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useMemo } from 'react';
import { buildViolinPlotConfig } from '../viz/violinPlotViz.js';
import { PlotlyChart } from './PlotlyChart.jsx';
import { resolvePlotTemplate } from './theme.js';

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
}) {
  const { data, layout } = useMemo(
    () => buildViolinPlotConfig(rows, {
      prop,
      groupBy,
      colourMap,
      markerColor,
      showBox,
      showMeanLine,
      log,
      title,
      template: resolvePlotTemplate(template),
    }),
    [rows, prop, groupBy, colourMap, markerColor, showBox, showMeanLine, log, title, template],
  );

  return <PlotlyChart data={data} layout={layout} height={height} showModeBar={showModeBar} />;
}
