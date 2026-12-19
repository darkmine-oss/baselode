/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Plotly from 'plotly.js-dist-min';
import {
  DISPLAY_CATEGORICAL,
  GRADED_COLOR_BY,
  classifyColumns,
  defaultChartType,
  getChartOptions,
  isMultiPropertyChartType,
} from '../data/columnMeta.js';
import { resolveTrackSettings, TrackSettingsMenu } from '../viz/TrackSettings.jsx';
import {
  BASELODE_TEMPLATE,
} from '../viz/baselodeTemplate.js';
import {
  BASELODE_DARK_TEMPLATE,
} from '../viz/baselodeDarkTemplate.js';
import {
  MULTI_SERIES_COLORWAY,
  buildIntervalPoints,
  buildPlotConfig,
  seriesColour,
} from '../viz/drillholeViz.js';
import { buildPointLogConfig } from '../viz/structuralViz.js';
import {
  buildSharedCategoryColours,
  legendColumnForTrack,
  mergeCategoryLegends,
  seriesLegendItems,
} from './stripLogLegend.js';
import {
  DEFAULT_ATTRIBUTE_COLUMN,
  DEFAULT_UNIT_COLUMN,
  derivePropertyMeta,
  formatPropertyLabel,
} from '../data/propertyLabels.js';
import {
  createPlotlyDrawLifecycle,
  observePlotlyResize,
} from '../viz/plotlyDrawLifecycle.js';
import {
  getToolUiThemeName,
  resolvePlotTemplate,
  toolUiChartClassName,
  useToolUiTemplate,
} from './theme.js';

function normalizeDepthRange(range) {
  if (!Array.isArray(range) || range.length !== 2) return null;
  const start = Number(range[0]);
  const end = Number(range[1]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start === end) return null;
  return start < end ? [start, end] : [end, start];
}

function toPlotlyDepthRange(range) {
  if (!range) return undefined;
  return [range[1], range[0]];
}

function extractDepthRange(update) {
  if (!update || typeof update !== 'object') return null;
  const arrayRange = update['yaxis.range'];
  if (Array.isArray(arrayRange) && arrayRange.length === 2) {
    return normalizeDepthRange(arrayRange);
  }
  const start = update['yaxis.range[0]'];
  const end = update['yaxis.range[1]'];
  if (start !== undefined && end !== undefined) {
    return normalizeDepthRange([start, end]);
  }
  return null;
}

// Top margin of a track: room for the Plotly mode bar when it shows.
const MODE_BAR_CLEARANCE = 28;
const PLAIN_TOP_MARGIN = 12;

// Row metadata columns: never offered to colour by.
const META_COLUMNS = new Set([DEFAULT_UNIT_COLUMN, DEFAULT_ATTRIBUTE_COLUMN]);

// The track's property already names the track above the chart (in its
// dropdown or title), so a single-property chart drops its value-axis title.
function withoutValueAxisTitle(layout) {
  const xaxis = layout?.xaxis;
  if (!xaxis?.title) return layout;
  return { ...layout, xaxis: { ...xaxis, title: { ...(typeof xaxis.title === 'object' ? xaxis.title : {}), text: '' } } };
}

function isCustomTrackLabel(label, property) {
  return Boolean(label && label !== property);
}

// Whether a column has any interval to draw in a hole, remembered per hole so
// every track and render asks once.
const drawableColumns = new WeakMap();
function isDrawableColumn(hole, property) {
  if (!hole) return false;
  let known = drawableColumns.get(hole);
  if (!known) {
    known = new Map();
    drawableColumns.set(hole, known);
  }
  if (!known.has(property)) known.set(property, buildIntervalPoints(hole, property, false).length > 0);
  return known.get(property);
}

// Numeric columns with something to draw that a multi-property track may
// show: its numeric property options plus the columns it was first asked to
// draw and is drawing now (`multiProps`), once each. Keeping the first
// request lets a user tick an unticked requested assay again.
function assayChoices(track, classified, hole, requestedAtStart = []) {
  const numeric = classified.numericCols;
  const options = track.propertyOptions?.length ? track.propertyOptions : numeric;
  const requested = Array.isArray(track.multiProps) ? track.multiProps : [];
  return [...new Set([...options, ...requestedAtStart, ...requested])]
    .filter((property) => numeric.includes(property) && isDrawableColumn(hole, property));
}

// Interval series for the candidate columns in order, skipping columns with
// nothing to draw, until `limit` are built.
function buildAssaySeries(hole, candidates, limit = Infinity) {
  const built = [];
  for (const property of new Set(candidates)) {
    if (built.length >= limit) break;
    const points = buildIntervalPoints(hole, property, false);
    if (points.length) built.push({ property, points });
  }
  return built;
}

// Chart types a track can draw: two-curve needs two distinct columns with
// something to draw.
function trackChartOptions(displayType, track, classified, hole, requestedAtStart) {
  const options = getChartOptions(displayType);
  if (!options.some((option) => option.value === 'two-curve')) return options;
  return assayChoices(track, classified, hole, requestedAtStart).length < 2
    ? options.filter((option) => option.value !== 'two-curve')
    : options;
}

function getSelectableProperties(classified, explicitOptions) {
  const builtin = [...classified.numericCols, ...classified.categoricalCols];
  if (!explicitOptions?.length) return builtin;

  const allowed = new Set(builtin);
  return explicitOptions.filter((property) => allowed.has(property));
}

function normalizeTrackConfig(track, {
  trackIndex = 0,
  hole,
  requestedAtStart,
  selectableProperties,
  classified,
  allowPropertySelection,
  allowChartTypeSelection,
  showLegend,
}) {
  const propertyOptions = getSelectableProperties(classified, track.propertyOptions ?? selectableProperties);
  const property = propertyOptions.includes(track.property)
    ? track.property
    : propertyOptions[0] ?? track.property;
  const inferredDisplayType = classified.byType[property] === DISPLAY_CATEGORICAL
    ? DISPLAY_CATEGORICAL
    : 'numeric';
  const displayType = track.chartType === 'categorical' || track.displayType === DISPLAY_CATEGORICAL
    ? DISPLAY_CATEGORICAL
    : inferredDisplayType;
  // Only a two-curve request needs the drawable-columns check here.
  const chartOptions = track.chartType === 'two-curve'
    ? trackChartOptions(displayType, { ...track, propertyOptions }, classified, hole, requestedAtStart)
    : getChartOptions(displayType);
  const chartType = chartOptions.some((option) => option.value === track.chartType)
    ? track.chartType
    : defaultChartType(displayType);

  return {
    ...track,
    id: track.id || `${property}-${trackIndex + 1}`,
    property,
    label: isCustomTrackLabel(track.label, track.property) ? track.label : undefined,
    displayType,
    chartType,
    propertyOptions,
    allowPropertySelection: track.allowPropertySelection ?? allowPropertySelection ?? false,
    // The settings gear is on unless the track or the strip log turns it off.
    allowChartTypeSelection: track.allowChartTypeSelection ?? allowChartTypeSelection ?? true,
    showLegend: track.showLegend ?? showLegend ?? true,
    logScale: track.logScale ?? false,
    usePatterns: track.usePatterns ?? false,
  };
}

// A ref holding the latest committed value, so effects can call the current
// callback without listing it as a dependency (callers often pass a new
// function on every render).
function useLatest(value) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

function applyDepthRange(layout, depthRange) {
  if (!depthRange) return layout;

  return {
    ...layout,
    yaxis: {
      ...(layout.yaxis || {}),
      autorange: false,
      range: toPlotlyDepthRange(depthRange),
    },
  };
}

// A legend entry's identity: its name and colour (two series can share a
// name).
function legendKey(item) {
  return `${item.label}\u0000${item.color}`;
}

// Hide the traces whose legend entry is in *hidden* (keys from legendKey),
// as Plotly's own legend does on a click.
// With *hideUnnamed*, a hidden entry also hides the unnamed traces drawn
// from the named ones (a two-curve chart's shading between its curves).
function withHiddenTraces(data, hidden, { hideUnnamed = false } = {}) {
  if (!hidden?.size) return data;
  const isHidden = (trace) => {
    const color = [trace.marker?.color, trace.line?.color, trace.fillcolor]
      .find((value) => typeof value === 'string');
    return hidden.has(legendKey({ label: String(trace.name), color }));
  };
  const anyHidden = data.some((trace) => trace?.name && isHidden(trace));
  if (!anyHidden) return data;
  return data.map((trace) => {
    if (!trace) return trace;
    if (!trace.name) return hideUnnamed ? { ...trace, visible: false } : trace;
    return isHidden(trace) ? { ...trace, visible: 'legendonly' } : trace;
  });
}

const EXPORT_LEGEND_SPACE = 28;

// The camera button downloads the chart with Plotly's legend drawn in: the
// card shows the legend as chips outside the chart, which an image would
// otherwise leave out.
const DOWNLOAD_WITH_LEGEND = {
  modeBarButtonsToRemove: ['toImage'],
  modeBarButtonsToAdd: [{
    name: 'downloadWithLegend',
    title: 'Download plot as a PNG',
    icon: Plotly.Icons?.camera,
    click: (graph) => {
      const margin = graph.layout?.margin || {};
      return Promise.resolve()
        .then(() => Plotly.downloadImage(
          {
            // Category bands hide their legend entries on screen (the chips
            // stand in); the image lists them.
            data: (graph.data || []).map((trace) => (trace?.meta?.baselodeLegendInExport
              ? { ...trace, showlegend: true }
              : trace)),
            layout: {
              ...graph.layout,
              showlegend: true,
              margin: { ...margin, t: (margin.t ?? 0) + EXPORT_LEGEND_SPACE },
            },
          },
          {
            format: 'png',
            filename: 'newplot',
            width: graph._fullLayout?.width,
            height: (graph._fullLayout?.height ?? 0) + EXPORT_LEGEND_SPACE,
          },
        ))
        .catch((error) => console.warn('Plot download failed', error));
    },
  }],
};

export function StripLogTrack({
  hole,
  track,
  requestedAtStart,
  classified,
  propertyMeta,
  height,
  template,
  showModeBar,
  depthRange,
  categoryColours,
  legendColumn,
  sharedHidden,
  legendKey: legendReportKey,
  columnsHole,
  onLegendChange,
  onTrackChange,
  onIntervalClick,
  onDepthRangeChange,
  onDepthRangeReset,
}) {
  const ref = useRef(null);
  // The rows a multi-assay track picks its assays from: this hole, or in a
  // multi-hole strip log every hole, so matching tracks draw the same assays.
  const choiceHole = columnsHole ?? hole;
  const plotLifecycleRef = useRef(null);
  if (!plotLifecycleRef.current) {
    plotLifecycleRef.current = createPlotlyDrawLifecycle();
  }
  const chartType = track.chartType || (track.displayType === DISPLAY_CATEGORICAL ? 'categorical' : 'markers+line');
  // Multi-property chart types (multi-line / multi-stacked / two-curve /
  // composition) draw from a series list instead of the single track property.
  const isMulti = isMultiPropertyChartType(chartType);
  // Stacked-assay traces carry customdata as [value, from, to]; the other
  // multi types have their own layouts (see the click handler).
  const isStackedAssay = chartType === 'multi-line' || chartType === 'multi-stacked';
  const isCategorical = track.displayType === DISPLAY_CATEGORICAL || chartType === 'categorical';
  const meta = propertyMeta?.[track.property];
  const trackLabel = formatPropertyLabel(track.label || track.property, meta);
  const numericCols = classified?.numericCols || [];
  const categoricalCols = classified?.categoricalCols || [];
  const points = useMemo(
    () => buildIntervalPoints(hole, track.property, isCategorical),
    [hole, isCategorical, track.property]
  );

  // Assays a multi-property chart may draw: the track's numeric options and
  // any columns it was asked to draw.
  // Only multi-property charts draw from this list, so other tracks skip it.
  const assayOptions = useMemo(
    () => (isMulti ? assayChoices(track, classified, choiceHole, requestedAtStart) : []),
    [choiceHole, classified, isMulti, requestedAtStart, track.multiProps, track.propertyOptions]
  );
  // Two-curve draws exactly two assays; the other multi charts up to three
  // by default.
  const assayLimit = chartType === 'two-curve' ? 2 : 3;

  // Multi-assay: one numeric series per selected column. Without `multiProps`
  // it starts from the track property and the next eligible columns; a
  // two-curve chart tops a shorter selection up to two. Columns are built one
  // at a time, skipping empty ones, until there are enough.
  const series = useMemo(() => {
    if (!isMulti) return null;
    // Requested columns are drawn as asked, whatever the property picker offers.
    const requested = Array.isArray(track.multiProps)
      ? track.multiProps.filter((property) => numericCols.includes(property))
      : [];
    const seed = [...(assayOptions.includes(track.property) ? [track.property] : []), ...assayOptions];
    if (requested.length && chartType === 'two-curve') {
      return buildAssaySeries(choiceHole, [...requested, ...seed], 2);
    }
    if (requested.length) return buildAssaySeries(choiceHole, requested);
    return buildAssaySeries(choiceHole, seed, assayLimit);
  }, [assayLimit, assayOptions, chartType, choiceHole, isMulti, numericCols, track.multiProps, track.property]);
  // The series this hole draws: the chosen assays, leaving out any it has no
  // rows for. The settings menu works on the chosen assays, so a change made
  // in one hole keeps the others' assays.
  // Each assay keeps the colour of its place among the chosen assays, so it
  // has one colour in every hole.
  const drawnSeries = useMemo(() => {
    if (!series || choiceHole === hole) return series;
    return series
      .map(({ property }, index) => ({
        property,
        color: chartType === 'composition'
          ? MULTI_SERIES_COLORWAY[index % MULTI_SERIES_COLORWAY.length]
          : seriesColour(property, index),
        points: buildIntervalPoints(hole, property, false),
      }))
      .filter(({ points: drawn }) => drawn.length);
  }, [chartType, choiceHole, hole, series]);
  // In a multi-hole strip log a hole draws what it has: one of a two-curve
  // track's assays as a single curve, and categories recorded only at single
  // depths as a point log, instead of an empty track.
  // A hole with none of a multi-assay track's assays draws nothing, never
  // the track's own property in their place.
  const lacksAssays = choiceHole !== hole && isMulti && Boolean(series?.length) && drawnSeries?.length === 0;
  const loneAssay = choiceHole !== hole && chartType === 'two-curve' && drawnSeries?.length === 1
    ? drawnSeries[0]
    : null;
  let drawnChartType = chartType;
  if (loneAssay) {
    // Markers too, so a single sample shows.
    drawnChartType = 'markers+line';
  } else if (choiceHole !== hole && chartType === 'categorical' && isCategorical
    && points.length && points.every((point) => point.from === point.to)) {
    drawnChartType = 'point-log';
  }

  // Colour-by: join the numeric track to a separate categorical column's
  // intervals at their mid-depths. Only for single numeric tracks.
  const graded = !isMulti && !isCategorical && track.colorBy === GRADED_COLOR_BY
    && ['markers', 'markers+line'].includes(chartType);
  const colorBy = useMemo(() => {
    if (isMulti || isCategorical) return null;
    const column = track.colorBy && track.colorBy !== track.property
      && categoricalCols.includes(track.colorBy) ? track.colorBy : '';
    if (!column) return null;
    const segments = buildIntervalPoints(hole, column, true);
    // The widget's shared colours, so a category matches the other tracks.
    return segments.length ? { property: column, segments, colourMap: categoryColours?.colourMap } : null;
  }, [hole, isMulti, isCategorical, categoricalCols, track.colorBy, categoryColours]);

  const plotConfig = useMemo(() => {
    if (lacksAssays) return { data: [], layout: {} };
    // Point log renders the categorical interval points (category in `val`,
    // mid-depth in `z`) via the structural builder instead of bands.
    const nextConfig = drawnChartType === 'point-log' && isCategorical
      ? buildPointLogConfig({
          rows: points,
          depthKey: 'z',
          categoryKey: 'val',
          colourMap: categoryColours?.colourMap,
          startFromZero: track.startFromZero === true,
          template: resolvePlotTemplate(template),
        })
      : buildPlotConfig({
          // A lone two-curve assay draws as one curve on the track's scale.
          points: loneAssay ? loneAssay.points : points,
          isCategorical,
          property: loneAssay ? loneAssay.property : track.label || track.property,
          chartType: drawnChartType,
          colourMap: categoryColours?.colourMap ?? track.colourMap,
          template: resolvePlotTemplate(template),
          meta: loneAssay ? propertyMeta?.[loneAssay.property] : meta,
          colorBy,
          graded,
          series: drawnSeries,
          metaByProperty: propertyMeta,
          logScale: track.logScale === true,
          stepped: track.stepped === true,
          fillArea: track.fillArea === true,
          startFromZero: track.startFromZero === true,
          // Hatch categorical bands with the built-in lithology patterns on opt-in.
          patternMap: isCategorical && track.usePatterns === true ? 'lithology' : undefined,
        });
    const layout = isMulti ? nextConfig.layout : withoutValueAxisTitle(nextConfig.layout);
    return {
      data: nextConfig.data,
      // Legends are drawn by the widget in one style, not inside the chart.
      layout: applyDepthRange({ ...layout, showlegend: false }, depthRange),
    };
  }, [categoryColours, chartType, drawnChartType, lacksAssays, loneAssay, colorBy, graded, isMulti, depthRange, isCategorical, meta, points, propertyMeta, drawnSeries, template, track.colourMap, track.label, track.logScale, track.stepped, track.fillArea, track.startFromZero, track.property, track.usePatterns]);
  // The categories this track drew, read from its traces: a colour-by
  // chart's include any uncategorised points.
  const categoryLegend = useMemo(() => {
    if (!legendColumn || track.showLegend === false) return null;
    // Only what the chart drew: bands skip zero-length rows, so a category
    // found only there has no band and no chip.
    const drawn = seriesLegendItems(plotConfig.data, { includeHidden: isCategorical });
    // In the column's shared order, whatever order the chart drew them in.
    const [legend] = mergeCategoryLegends(
      [{ column: legendColumn, items: drawn }],
      new Map(categoryColours ? [[legendColumn, categoryColours]] : [])
    );
    return legend ?? null;
  }, [categoryColours, isCategorical, legendColumn, plotConfig.data, track.showLegend]);
  // The key this track's category legend is reported under: the track, or
  // in a multi-hole strip log the hole and track.
  const trackKey = legendReportKey ?? (track.id || track.property);
  const onLegendChangeRef = useLatest(onLegendChange);
  useEffect(() => {
    onLegendChangeRef.current?.(trackKey, categoryLegend);
  }, [categoryLegend, onLegendChangeRef, trackKey]);
  useEffect(() => () => onLegendChangeRef.current?.(trackKey, null), [onLegendChangeRef, trackKey]);
  // Categories go in the strip log's key; a chart's own series (assays)
  // stay with their track.
  const legendItems = useMemo(
    () => (isMulti && track.showLegend !== false ? seriesLegendItems(plotConfig.data) : []),
    [isMulti, plotConfig.data, track.showLegend]
  );
  // Assays switched off from this track's chips. They belong to the chart
  // the track shows now: a new property or chart type starts with every
  // assay shown. Categories are hidden from the strip log's key.
  const legendScope = [track.property, chartType].join('\u0000');
  const [ownHidden, setOwnHidden] = useState(() => ({ scope: legendScope, keys: new Set() }));
  const ownKeys = ownHidden.scope === legendScope ? ownHidden.keys : null;
  // Cleared on a change, so returning to a chart also shows every assay.
  useEffect(() => {
    setOwnHidden((current) => (current.scope === legendScope ? current : { scope: legendScope, keys: new Set() }));
  }, [legendScope]);
  // A track drawing a key column follows the key, whether or not it adds
  // entries to it.
  const hidden = legendColumn && !isMulti ? sharedHidden : ownKeys;
  const toggleOwn = useCallback((item) => {
    setOwnHidden((current) => {
      const next = new Set(current.scope === legendScope ? current.keys : []);
      const key = legendKey(item);
      if (next.has(key)) next.delete(key); else next.add(key);
      return { scope: legendScope, keys: next };
    });
  }, [legendScope]);
  const drawnData = useMemo(() => {
    const data = withHiddenTraces(plotConfig.data, hidden, { hideUnnamed: chartType === 'two-curve' });
    // Bands keep their legend entries hidden on screen; downloads show them.
    if (!isCategorical) return data;
    const seen = new Set();
    return data.map((trace) => {
      if (!trace?.name || trace.showlegend !== false || seen.has(trace.name)) return trace;
      seen.add(trace.name);
      return { ...trace, meta: { ...(trace.meta || {}), baselodeLegendInExport: true } };
    });
  }, [chartType, hidden, isCategorical, plotConfig.data]);
  // A colour-by track says which column its colours follow, as the key may
  // hold more than one.
  const colourNote = !isMulti && !isCategorical && categoryLegend
    ? formatPropertyLabel(legendColumn, propertyMeta?.[legendColumn])
    : null;
  const chartOptions = useMemo(
    () => (track.allowChartTypeSelection
      ? trackChartOptions(track.displayType, track, classified, choiceHole, requestedAtStart)
      : getChartOptions(track.displayType)),
    [choiceHole, classified, requestedAtStart, track.allowChartTypeSelection, track.displayType, track.multiProps, track.propertyOptions]
  );
  const colorByOptions = useMemo(
    () => categoricalCols.filter((column) => column !== track.property && !META_COLUMNS.has(column)),
    [categoricalCols, track.property]
  );
  // The chart type and display options (colour, line, log, patterns,
  // start at 0) sit behind the same settings gear as the standard strip log.
  const settings = track.allowChartTypeSelection
    ? resolveTrackSettings({
        displayType: track.displayType,
        chartType,
        chartOptions,
        stepped: track.stepped === true,
        fillArea: track.fillArea === true,
        colorBy: track.colorBy,
        logScale: track.logScale === true,
        depthWindow: Boolean(depthRange),
        colorByOptions,
      })
    : { any: false };
  const showPropertySelect = track.allowPropertySelection && track.propertyOptions.length > 0;
  // Multi-property charts choose their assays in the settings menu, so every
  // track header stays one row tall and the depth axes line up.
  const showAssays = showPropertySelect && isMulti && assayOptions.length > 0;
  const plotted = (series || []).map((entry) => entry.property);
  // A multi chart keeps at least one assay; two-curve keeps exactly two (a
  // new pick replaces the older one, and neither can just be removed).
  const pickAssays = (selected) => {
    if (chartType !== 'two-curve') return selected.length ? selected : null;
    if (selected.length < 2) return null;
    const added = selected.filter((property) => !plotted.includes(property));
    const kept = plotted.filter((property) => selected.includes(property));
    return [...added, ...kept].slice(0, 2);
  };
  // Settings back to defaults leave the track without them (a reset colour
  // is no colorBy, not an empty one).
  const applySettings = (patch) => {
    onTrackChange?.({ ...track, ...patch, ...(patch.colorBy === '' ? { colorBy: undefined } : {}) });
  };
  // The title names the track only when no dropdown already does, or when
  // the track has its own label.
  const showDropdown = showPropertySelect && !isMulti;
  const showTitle = !showDropdown || Boolean(track.label);
  const hasControls = showDropdown || settings.any || showAssays;
  // Without a dropdown the title shares its row with the gear; with one, a
  // custom label sits on its own line above the dropdown.
  const titleInControls = showTitle && !showDropdown && hasControls;
  // A multi-property track is named by the assays it draws.
  const titleText = isMulti && !track.label && plotted.length
    ? plotted.map((property) => formatPropertyLabel(property, propertyMeta?.[property])).join(', ')
    : trackLabel;

  const onIntervalClickRef = useLatest(onIntervalClick);
  const onDepthRangeChangeRef = useLatest(onDepthRangeChange);
  const onDepthRangeResetRef = useLatest(onDepthRangeReset);
  const hasIntervalClick = Boolean(onIntervalClick);
  const hasDepthRangeChange = Boolean(onDepthRangeChange);

  useEffect(() => {
    const target = ref.current;
    if (!target) return undefined;

    if (!drawnData.length) {
      target.replaceChildren(document.createTextNode(`No data for ${trackLabel}`));
      return undefined;
    }

    const handleClick = (event) => {
      const point = event?.points?.[0];
      const handleIntervalClick = onIntervalClickRef.current;
      if (!point || !handleIntervalClick) return;
      const cd = Array.isArray(point.customdata) ? point.customdata : [];
      // customdata layouts: stacked-assay traces store [trueValue, from, to]
      // (one series per assay); composition stores [rawValue, pct, from, to];
      // every other interval track stores [from, to, ...]. Two-curve and
      // point-log traces carry no interval customdata — report the clicked
      // depth as a zero-length interval.
      let from = cd[0];
      let to = cd[1];
      let value = isCategorical ? point.data?.name : point.x;
      let property = loneAssay ? loneAssay.property : track.property;
      if (isStackedAssay) {
        [value, from, to] = cd;
        property = point.data?.name || track.property;
      } else if (chartType === 'composition') {
        [value, , from, to] = cd;
        property = point.data?.name || track.property;
      } else if (drawnChartType === 'two-curve' || drawnChartType === 'point-log') {
        from = point.y;
        to = point.y;
        if (drawnChartType === 'two-curve') property = point.data?.name || track.property;
      }
      handleIntervalClick({
        trackId: track.id || track.property,
        property,
        value,
        from: Number(from),
        to: Number(to),
        pointIndex: point.pointIndex,
      });
    };

    const handleRelayout = (update) => {
      const nextRange = extractDepthRange(update);
      const handleDepthRangeChange = onDepthRangeChangeRef.current;
      if (!nextRange && update?.['yaxis.autorange'] === true) {
        // Autoscale on one track resets the window for every track.
        onDepthRangeResetRef.current?.({ trackId: track.id || track.property });
        return;
      }
      if (nextRange && handleDepthRangeChange) {
        handleDepthRangeChange({
          trackId: track.id || track.property,
          depthRange: nextRange,
        });
      }
    };

    target.removeAllListeners?.('plotly_click');
    target.removeAllListeners?.('plotly_relayout');
    const plotEpoch = plotLifecycleRef.current.begin();

    try {
      plotLifecycleRef.current.track(Plotly.react(
        target,
        drawnData,
        {
          ...plotConfig.layout,
          height,
          title: undefined,
          margin: { ...plotConfig.layout.margin, t: showModeBar ? MODE_BAR_CLEARANCE : PLAIN_TOP_MARGIN },
        },
        {
          displayModeBar: showModeBar,
          responsive: false,
          ...(showModeBar ? DOWNLOAD_WITH_LEGEND : {}),
        }
      ));
    } catch (error) {
      console.warn('Plot render error', error);
    }

    if (hasIntervalClick) {
      target.on?.('plotly_click', handleClick);
    }
    if (hasDepthRangeChange) {
      target.on?.('plotly_relayout', handleRelayout);
    }

    return () => {
      target.removeAllListeners?.('plotly_click');
      target.removeAllListeners?.('plotly_relayout');
      plotLifecycleRef.current.purgeWhenIdle(target, Plotly, plotEpoch);
    };
  }, [
    height,
    hasDepthRangeChange,
    hasIntervalClick,
    drawnData,
    plotConfig.layout,
    showModeBar,
    track.id,
    track.property,
    trackLabel,
    isCategorical,
    isStackedAssay,
    loneAssay,
    drawnChartType,
    chartType,
  ]);

  useEffect(() => {
    const target = ref.current;
    if (!target) return undefined;
    return observePlotlyResize(target, Plotly, plotLifecycleRef.current);
  }, []);

  return (
    <section className="baselode-tool-strip-log__track" aria-label={trackLabel}>
      {/* Title and controls share one header cell, so the plots of side-by-side
          tracks start at the same height whatever each header holds. */}
      <div className="baselode-tool-strip-log__head">
      {showTitle && !titleInControls && (
        <div className="baselode-tool-strip-log__track-title">{titleText}</div>
      )}

      {hasControls && (
        <div className="baselode-tool-strip-log__controls">
          {titleInControls && (
            <div className="baselode-tool-strip-log__track-title" title={titleText}>{titleText}</div>
          )}
          {showDropdown && (
            <select
              aria-label="Property"
              value={track.property}
              onChange={(event) => {
                onTrackChange?.({
                  ...track,
                  property: event.target.value,
                });
              }}
            >
              {track.propertyOptions.map((option) => (
                <option key={option} value={option}>
                  {formatPropertyLabel(option, propertyMeta?.[option])}
                </option>
              ))}
            </select>
          )}
          <TrackSettingsMenu
            settings={settings}
            chartOptions={chartOptions}
            chartType={chartType}
            values={{
              colorBy: track.colorBy,
              stepped: track.stepped,
              fillArea: track.fillArea,
              logScale: track.logScale,
              usePatterns: track.usePatterns,
              startFromZero: track.startFromZero,
            }}
            colorByOptions={colorByOptions}
            propertyMeta={propertyMeta}
            assays={showAssays ? {
              options: assayOptions,
              selected: plotted,
              onChange: (selected) => {
                const multiProps = pickAssays(selected);
                if (multiProps) onTrackChange?.({ ...track, multiProps });
              },
            } : undefined}
            onChange={applySettings}
          />
        </div>
      )}
      </div>

      {/* Sized to the chart, not to what Plotly has drawn so far: the resize
          observer reads this box, and a grid row would otherwise settle it
          at its minimum before the first draw. */}
      <div
        className={`baselode-tool-strip-log__plot ${toolUiChartClassName(template)}`}
        style={{ height }}
        ref={ref}
      />

      {legendItems.length > 0 || colourNote ? (
        <div className="baselode-tool-strip-log__legend">
          {legendItems.length > 0 && (
            <LegendChips items={legendItems} hidden={hidden} onToggle={toggleOwn} />
          )}
          {colourNote && <p className="baselode-tool-strip-log__legend-note">Coloured by {colourNote}</p>}
        </div>
      ) : <div className="baselode-tool-strip-log__legend" aria-hidden="true" />}
    </section>
  );
}

export function LegendChips({ title, items, hidden, onToggle }) {
  return (
    <ul className="baselode-tool-strip-log__chips" aria-label={title ? `${title} legend` : 'Legend'}>
      {title && <li className="baselode-tool-strip-log__chips-title">{title}</li>}
      {items.map((item) => {
        const key = legendKey(item);
        const off = hidden?.has(key) === true;
        return (
          <li key={key} className="baselode-tool-strip-log__chip">
            {/* Shows or hides the entry's traces, as Plotly's legend does. */}
            <button
              type="button"
              className={`baselode-tool-strip-log__chip-toggle${off ? ' is-off' : ''}`}
              aria-pressed={!off}
              title={off ? `Show ${item.label}` : `Hide ${item.label}`}
              onClick={() => onToggle?.(item)}
            >
              <span className="baselode-tool-strip-log__chip-swatch" style={{ backgroundColor: item.color }} />
              {item.label}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The state one strip log keeps: track configs and their changes, the depth
 * window, shared category colours and the shared key's toggles. `hole` is
 * the hole whose columns the tracks choose from (for a multi-hole strip
 * log, every hole's rows together).
 */
export function useStripLogState({
  hole,
  tracks,
  propertyOptions,
  propertyMeta,
  deriveMetaFromRows,
  allowPropertySelection,
  allowChartTypeSelection,
  showLegend,
  depthRange,
  defaultDepthRange,
  onPropertyChange,
  onTrackChange,
  onDepthRangeChange,
}) {
  const classified = useMemo(
    () => classifyColumns(hole?.points || []),
    [hole]
  );
  const selectableProperties = useMemo(
    () => getSelectableProperties(classified, propertyOptions),
    [classified, propertyOptions]
  );
  // Per-property unit / source metadata. Explicit `propertyMeta` always wins;
  // when `deriveMetaFromRows` is enabled, keys absent from `propertyMeta` are
  // back-filled from the rows' `analysis_uom` / `analyte_attribute` columns.
  // With neither supplied, output is identical to the pre-metadata behaviour.
  const resolvedPropertyMeta = useMemo(() => {
    const explicit = (propertyMeta && typeof propertyMeta === 'object') ? propertyMeta : null;
    if (!deriveMetaFromRows) return explicit ?? undefined;
    // Exclude the row-level metadata columns themselves so they don't count as
    // populated "measurement" properties when derivePropertyMeta checks each
    // row for a single unambiguous target.
    const allProperties = [...classified.numericCols, ...classified.categoricalCols]
      .filter((property) => property !== DEFAULT_UNIT_COLUMN && property !== DEFAULT_ATTRIBUTE_COLUMN);
    const derived = derivePropertyMeta(hole?.points || [], allProperties);
    if (!explicit) return derived;
    const merged = { ...derived };
    Object.entries(explicit).forEach(([key, value]) => {
      merged[key] = { ...derived[key], ...value };
    });
    return merged;
  }, [propertyMeta, deriveMetaFromRows, classified, hole]);
  const normalizedInitialTracks = useMemo(
    () => tracks.map((track, trackIndex) => normalizeTrackConfig(track, {
      trackIndex,
      hole,
      selectableProperties,
      classified,
      allowPropertySelection,
      allowChartTypeSelection,
      showLegend,
    })),
    [allowChartTypeSelection, allowPropertySelection, classified, hole, selectableProperties, showLegend, tracks]
  );
  // A new controlled range redraws the tracks even when its depths are
  // unchanged, which restores a track whose zoom the parent rejected.
  const controlledDepthRange = normalizeDepthRange(depthRange);
  const initialDepthRange = controlledDepthRange ?? normalizeDepthRange(defaultDepthRange);
  const [trackState, setTrackState] = useState(normalizedInitialTracks);
  // The assays each track was first asked to draw, kept as choices after the
  // user unticks them.
  const requestedAssays = useMemo(() => new Map(normalizedInitialTracks.map((track) => [
    track.id || track.property,
    Array.isArray(track.multiProps) ? track.multiProps : undefined,
  ])), [normalizedInitialTracks]);
  const [localDepthRange, setLocalDepthRange] = useState(initialDepthRange);

  useEffect(() => {
    setTrackState(normalizedInitialTracks);
  }, [normalizedInitialTracks]);

  useEffect(() => {
    if (controlledDepthRange) {
      setLocalDepthRange(controlledDepthRange);
    }
  }, [controlledDepthRange?.[0], controlledDepthRange?.[1]]);

  // A new initial window (new data) replaces the current one.
  const defaultWindow = normalizeDepthRange(defaultDepthRange);
  const firstDefault = useRef(true);
  useEffect(() => {
    if (firstDefault.current) {
      firstDefault.current = false;
      return;
    }
    if (!normalizeDepthRange(depthRange)) setLocalDepthRange(normalizeDepthRange(defaultDepthRange));
  }, [defaultWindow?.[0], defaultWindow?.[1]]);

  const resolvedDepthRange = controlledDepthRange ?? localDepthRange;
  // One colour per category across the widget, whichever track draws it.
  // Each column's entry keeps its identity while its colours are unchanged,
  // so a change to one track does not redraw the others.
  const sharedColoursRef = useRef(new Map());
  const sharedColours = useMemo(() => {
    const previous = sharedColoursRef.current;
    const next = buildSharedCategoryColours(hole, trackState, classified.categoricalCols);
    next.forEach((entry, column) => {
      const before = previous.get(column);
      if (before && JSON.stringify(before.items) === JSON.stringify(entry.items)) next.set(column, before);
    });
    sharedColoursRef.current = next;
    return next;
  }, [classified, hole, trackState]);
  const legendColumns = trackState.map((track) => legendColumnForTrack(track, classified.categoricalCols));
  // The category legends the tracks drew, for the shared key.
  const [drawnLegends, setDrawnLegends] = useState(() => new Map());
  const handleLegendChange = useCallback((trackKey, legend) => {
    setDrawnLegends((current) => {
      if (JSON.stringify(current.get(trackKey) ?? null) === JSON.stringify(legend ?? null)) return current;
      const next = new Map(current);
      if (legend) next.set(trackKey, legend);
      else next.delete(trackKey);
      return next;
    });
  }, []);
  // Categories switched off in the shared key, per column; they hide in
  // every track that draws the column.
  const [sharedHidden, setSharedHidden] = useState(() => new Map());
  const toggleShared = useCallback((column, item) => {
    setSharedHidden((current) => {
      const next = new Map(current);
      const keys = new Set(next.get(column) ?? []);
      const key = legendKey(item);
      if (keys.has(key)) keys.delete(key); else keys.add(key);
      next.set(column, keys);
      return next;
    });
  }, []);
  const controlledDepthRangeRef = useLatest(controlledDepthRange);
  const defaultDepthRangeRef = useLatest(defaultDepthRange);
  const onDepthRangeChangeRef = useLatest(onDepthRangeChange);
  // Stable, so passing it to every track does not redraw them on each render.
  const handleDepthRangeChange = useCallback((event) => {
    if (!controlledDepthRangeRef.current && event?.depthRange) {
      setLocalDepthRange(event.depthRange);
    }
    onDepthRangeChangeRef.current?.(event);
  }, [controlledDepthRangeRef, onDepthRangeChangeRef]);
  // Autoscale: every track goes back to the initial window (a new array, so
  // a track already showing it redraws too), or to its own extent if none.
  const handleDepthRangeReset = useCallback((event) => {
    const initial = controlledDepthRangeRef.current ?? normalizeDepthRange(defaultDepthRangeRef.current);
    setLocalDepthRange(initial ? [...initial] : null);
    if (initial) onDepthRangeChangeRef.current?.({ ...event, depthRange: [...initial] });
  }, [controlledDepthRangeRef, defaultDepthRangeRef, onDepthRangeChangeRef]);

  function handleTrackChange(nextTrack) {
    const nextState = trackState.map((track) => {
      if ((track.id || track.property) !== (nextTrack.id || nextTrack.property)) {
        return track;
      }

      const property = nextTrack.property ?? track.property;
      const nextDisplayType = classified.byType[property] === DISPLAY_CATEGORICAL
        ? DISPLAY_CATEGORICAL
        : 'numeric';
      const normalized = normalizeTrackConfig({
        ...track,
        ...nextTrack,
        property,
        displayType: nextTrack.chartType === 'categorical' ? DISPLAY_CATEGORICAL : nextDisplayType,
        chartType: nextTrack.property && nextTrack.property !== track.property
          ? defaultChartType(nextDisplayType)
          : nextTrack.chartType ?? track.chartType,
        label: isCustomTrackLabel(track.label, track.property) ? track.label : undefined,
      }, {
        hole,
        requestedAtStart: requestedAssays.get(track.id || track.property),
        selectableProperties,
        classified,
        allowPropertySelection,
        allowChartTypeSelection,
        showLegend,
      });
      // A cleared colour leaves the track without colorBy (the schema has no
      // empty value for it).
      if (normalized.colorBy === undefined) delete normalized.colorBy;
      onTrackChange?.(normalized);
      if (property !== track.property) {
        onPropertyChange?.({
          trackId: normalized.id || normalized.property,
          property: normalized.property,
          displayType: normalized.displayType,
          chartType: normalized.chartType,
        });
      }
      return normalized;
    });

    setTrackState(nextState);
  }


  return {
    classified,
    resolvedPropertyMeta,
    trackState,
    requestedAssays,
    resolvedDepthRange,
    sharedColours,
    legendColumns,
    drawnLegends,
    handleLegendChange,
    sharedHidden,
    toggleShared,
    handleDepthRangeChange,
    handleDepthRangeReset,
    handleTrackChange,
  };
}

export function BaselodeStripLogToolUI({
  id,
  title,
  hole,
  tracks,
  height = 420,
  template: templateProp,
  showModeBar = false,
  propertyOptions,
  propertyMeta,
  deriveMetaFromRows = false,
  allowPropertySelection = false,
  allowChartTypeSelection,
  showLegend,
  depthRange,
  defaultDepthRange,
  onPropertyChange,
  onTrackChange,
  onIntervalClick,
  onDepthRangeChange,
}) {
  const [rootRef, template] = useToolUiTemplate(templateProp);
  const {
    classified,
    resolvedPropertyMeta,
    trackState,
    requestedAssays,
    resolvedDepthRange,
    sharedColours,
    legendColumns,
    drawnLegends,
    handleLegendChange,
    sharedHidden,
    toggleShared,
    handleDepthRangeChange,
    handleDepthRangeReset,
    handleTrackChange,
  } = useStripLogState({
    hole,
    tracks,
    propertyOptions,
    propertyMeta,
    deriveMetaFromRows,
    allowPropertySelection,
    allowChartTypeSelection,
    showLegend,
    depthRange,
    defaultDepthRange,
    onPropertyChange,
    onTrackChange,
    onDepthRangeChange,
  });
  // One key for the strip log: each category column's categories once.
  const sharedKey = mergeCategoryLegends(
    trackState.map((track) => drawnLegends.get(track.id || track.property)),
    sharedColours
  );
  return (
    <article
      ref={rootRef}
      className="baselode-tool baselode-tool-strip-log"
      data-tool-ui-id={id}
      data-baselode-theme={getToolUiThemeName(template)}
    >
      <header className="baselode-tool__header baselode-tool-strip-log__header">
        <div>
          <div className="baselode-tool__eyebrow baselode-tool-strip-log__eyebrow">{hole.id}</div>
          <h3 className="baselode-tool__title">{title || 'Strip log'}</h3>
        </div>
      </header>
      {sharedKey.length > 0 && (
        <div className="baselode-tool-strip-log__key">
          {sharedKey.map((group) => (
            <LegendChips
              key={group.column}
              title={formatPropertyLabel(group.column, resolvedPropertyMeta?.[group.column])}
              items={group.items}
              hidden={sharedHidden.get(group.column)}
              onToggle={(item) => toggleShared(group.column, item)}
            />
          ))}
        </div>
      )}
      <div className="baselode-tool-strip-log__tracks" style={{ '--baselode-tool-strip-log-height': `${height}px` }}>
        {trackState.map((track, index) => (
          <StripLogTrack
            key={track.id || track.property}
            hole={hole}
            track={track}
            requestedAtStart={requestedAssays.get(track.id || track.property)}
            classified={classified}
            propertyMeta={resolvedPropertyMeta}
            height={height}
            template={template}
            showModeBar={showModeBar}
            depthRange={resolvedDepthRange}
            categoryColours={legendColumns[index] ? sharedColours.get(legendColumns[index]) : undefined}
            legendColumn={legendColumns[index]}
            sharedHidden={legendColumns[index] ? sharedHidden.get(legendColumns[index]) : undefined}
            onLegendChange={handleLegendChange}
            onTrackChange={handleTrackChange}
            onIntervalClick={onIntervalClick}
            onDepthRangeChange={handleDepthRangeChange}
            onDepthRangeReset={handleDepthRangeReset}
          />
        ))}
      </div>
    </article>
  );
}
