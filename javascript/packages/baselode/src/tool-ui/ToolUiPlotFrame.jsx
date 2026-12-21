/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useMemo, useRef, useState } from 'react';
import Plotly from 'plotly.js-dist-min';
import { PlotlyChart } from './PlotlyChart.jsx';
import { getToolUiThemeName, toolUiChartClassName } from './theme.js';

/**
 * *layout* with *title* drawn by Plotly, and the top margin widened for it,
 * for an image download: the card shows the title in its HTML header, which
 * an exported figure does not include.
 */
export function withExportTitle(layout, title) {
  const margin = layout?.margin || {};
  return {
    ...layout,
    title: { ...(layout?.title || {}), text: title },
    margin: { ...margin, t: (margin.t ?? 20) + 30 },
  };
}

/**
 * Mode-bar config whose camera button downloads the figure with the title
 * `titleRef` holds: Plotly's own button would export it without one. The
 * title is read at click time because Plotly 2 keeps a mode-bar button whose
 * name is unchanged, with its first click handler, across `Plotly.react`.
 * *onResult* gets the error of a failed download, or null after a good one.
 */
function titledDownloadConfig(titleRef, onResult) {
  return {
    modeBarButtonsToRemove: ['toImage'],
    modeBarButtonsToAdd: [{
      name: 'downloadWithTitle',
      title: 'Download plot as a PNG',
      icon: Plotly.Icons?.camera,
      click: (graph) => Promise.resolve()
        .then(() => Plotly.downloadImage(
          { data: graph.data, layout: withExportTitle(graph.layout, titleRef.current) },
          {
            format: 'png',
            filename: 'newplot',
            width: graph._fullLayout?.width,
            height: graph._fullLayout?.height,
          },
        ))
        .then(() => onResult(null), (error) => onResult(error)),
    }],
  };
}

// The templates' mode bar removals, less the select tools.
const SELECTABLE_MODEBAR_REMOVE = ['autoScale2d'];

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
 * ready : boolean, optional
 *     False until the widget has read its palette (`useToolUiTemplate`'s
 *     third value): the chart is drawn once, in the app's colours.
 * title : string, optional
 *     Shown in the card header rather than inside the chart.
 * data, layout : object
 *     The Plotly figure.
 * height : number
 *     Chart height in pixels, not counting the header.
 * showModeBar : boolean
 * events : object, optional
 *     Plotly event handlers, from `useChartRowEvents`.
 * selectable : boolean, optional
 *     Show the mode bar's box and lasso select tools, which the Baselode
 *     templates otherwise remove.
 * clickable : boolean, optional
 *     Hover the closest point rather than the templates' unified x hover,
 *     so a click reports the point under the cursor.
 */
export function ToolUiPlotFrame({
  rootRef,
  uiRevision,
  kind,
  template,
  title,
  data,
  layout,
  height,
  showModeBar,
  events,
  selectable = false,
  clickable = false,
  ready = true,
}) {
  // Plotly keeps selected points by trace index; new data clears them so a
  // selection never moves to a different sample.
  const dataRevision = useRef({ data: undefined, count: 0 });
  if (dataRevision.current.data !== data) {
    dataRevision.current = { data, count: dataRevision.current.count + 1 };
  }
  const selectionRevision = dataRevision.current.count;
  const shownLayout = useMemo(() => {
    return {
      ...layout,
      // Keep the user's zoom and pan while the result id stays the same (new
      // data, a theme change); a different id resets them.
      uirevision: layout?.uirevision ?? uiRevision ?? 'baselode-tool-ui',
      selectionrevision: selectionRevision,
      // Series the user hid stay hidden only while the series are the same,
      // so a hidden group never passes to another one.
      legend: {
        ...layout?.legend,
        uirevision: (data || []).map((trace) => trace?.name ?? '').join('\u0000'),
      },
      ...(selectable ? { modebar: { ...layout?.modebar, remove: SELECTABLE_MODEBAR_REMOVE } } : {}),
      ...(clickable ? { hovermode: 'closest' } : {}),
    };
  }, [layout, data, selectable, clickable, uiRevision, selectionRevision]);
  const titleRef = useRef(title);
  titleRef.current = title;
  const titled = Boolean(title);
  // Plotly's own camera button tells the user when a snapshot fails; so does this one.
  const [downloadError, setDownloadError] = useState(null);
  const config = useMemo(
    () => (titled && showModeBar ? titledDownloadConfig(titleRef, setDownloadError) : undefined),
    [titled, showModeBar],
  );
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
      {downloadError && (
        <p className="baselode-tool__notice" role="alert">
          The image could not be downloaded
          {downloadError.message ? `: ${downloadError.message}` : '.'}
        </p>
      )}
      <div className={`baselode-tool-plot__chart ${toolUiChartClassName(template)}`}>
        {ready
          ? <PlotlyChart data={data} layout={shownLayout} height={height} showModeBar={showModeBar} config={config} events={events} />
          : <div style={{ height }} />}
      </div>
    </article>
  );
}
