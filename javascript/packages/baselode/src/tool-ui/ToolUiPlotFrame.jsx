/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { PlotlyChart } from './PlotlyChart.jsx';
import { getToolUiThemeName, toolUiChartClassName } from './theme.js';

/**
 * The card every analytics plot Tool UI renders in: the theme's palette, an
 * optional title header, and the chart shown on a transparent paper so the
 * card (or glass) shows through.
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
      <div className={`baselode-tool-plot__chart ${toolUiChartClassName(template)}`}>
        <PlotlyChart data={data} layout={layout} height={height} showModeBar={showModeBar} />
      </div>
    </article>
  );
}
