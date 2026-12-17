/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useMemo } from 'react';
import { PlotlyChart } from './PlotlyChart.jsx';
import { getToolUiThemeName, withFramePaper } from './theme.js';

/**
 * The card every analytics plot Tool UI renders in: the theme's palette, an
 * optional title header, and the chart on a transparent paper so the card
 * (or glass) shows through.
 *
 * Parameters
 * ----------
 * rootRef : React ref
 *     Attached to the card; the ref `useToolUiTemplate` returns.
 * kind : string
 *     Modifier class, e.g. 'scatter' gives `baselode-tool-plot--scatter`.
 * template : string
 *     The resolved template name: 'baselode', 'baselode-dark' or 'plotly-default'.
 * title : string, optional
 *     Shown in the card header rather than inside the chart.
 * data, layout : object
 *     The Plotly figure.
 * height : number
 *     Chart height in pixels, not counting the header.
 * showModeBar : boolean
 */
export function ToolUiPlotFrame({
  rootRef,
  kind,
  template,
  title,
  data,
  layout,
  height,
  showModeBar,
}) {
  const chartLayout = useMemo(() => withFramePaper(layout, template), [layout, template]);
  return (
    <article
      ref={rootRef}
      className={`baselode-tool baselode-tool-plot baselode-tool-plot--${kind}`}
      data-baselode-theme={getToolUiThemeName(template)}
    >
      {title && (
        <header className="baselode-tool__header">
          <h3 className="baselode-tool__title">{title}</h3>
        </header>
      )}
      <div className="baselode-tool-plot__chart">
        <PlotlyChart data={data} layout={chartLayout} height={height} showModeBar={showModeBar} />
      </div>
    </article>
  );
}
