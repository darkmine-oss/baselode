/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Plotly from 'plotly.js-dist-min';
import {
  DISPLAY_CATEGORICAL,
  classifyColumns,
  defaultChartType,
  getChartOptions,
  isMultiPropertyChartType,
} from '../data/columnMeta.js';
import {
  BASELODE_TEMPLATE,
} from '../viz/baselodeTemplate.js';
import {
  BASELODE_DARK_TEMPLATE,
} from '../viz/baselodeDarkTemplate.js';
import {
  buildIntervalPoints,
  buildPlotConfig,
} from '../viz/drillholeViz.js';
import { buildPointLogConfig } from '../viz/structuralViz.js';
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
import { getToolUiThemeName, getToolUiThemeStyle } from './theme.js';

function resolveTemplate(template) {
  if (template === 'baselode-dark') return BASELODE_DARK_TEMPLATE;
  if (template === 'plotly-default') return null;
  return BASELODE_TEMPLATE;
}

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

function isCustomTrackLabel(label, property) {
  return Boolean(label && label !== property);
}

function getSelectableProperties(classified, explicitOptions) {
  const builtin = [...classified.numericCols, ...classified.categoricalCols];
  if (!explicitOptions?.length) return builtin;

  const allowed = new Set(builtin);
  return explicitOptions.filter((property) => allowed.has(property));
}

function normalizeTrackConfig(track, {
  trackIndex = 0,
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
  const chartOptions = getChartOptions(displayType);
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
    allowChartTypeSelection: track.allowChartTypeSelection ?? allowChartTypeSelection ?? false,
    showLegend: track.showLegend ?? showLegend ?? displayType === DISPLAY_CATEGORICAL,
    logScale: track.logScale ?? false,
    usePatterns: track.usePatterns ?? false,
  };
}

function getLegendItems(plotData) {
  if (!Array.isArray(plotData) || !plotData.length) return [];

  return plotData
    .map((trace) => {
      const colour = trace?.marker?.color;
      const label = trace?.name;
      if (!label || typeof colour !== 'string') return null;
      return { label, color: colour };
    })
    .filter(Boolean);
}

function sameDepthRange(a, b) {
  if (a === b) return true;
  return Boolean(a && b && a[0] === b[0] && a[1] === b[1]);
}

/**
 * A ref holding the latest committed value, for event handlers. Updated in
 * a layout effect, so a render React abandons or suspends never redirects
 * events from the visible chart.
 */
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

function StripLogTrack({
  hole,
  track,
  classified,
  propertyMeta,
  height,
  template,
  showModeBar,
  depthRange,
  onTrackChange,
  onIntervalClick,
  onDepthRangeChange,
}) {
  const ref = useRef(null);
  const plotLifecycleRef = useRef(null);
  if (!plotLifecycleRef.current) {
    plotLifecycleRef.current = createPlotlyDrawLifecycle();
  }
  // Handlers are read when an event fires, so a new callback identity from
  // the parent does not redraw the chart.
  const onIntervalClickRef = useLatest(onIntervalClick);
  const onDepthRangeChangeRef = useLatest(onDepthRangeChange);
  const depthRangeRef = useLatest(depthRange);
  // Ranges this track applied itself by relayout whose plotly_relayout
  // events may still arrive; they are not user zooms.
  const programmaticRangesRef = useRef([]);
  // Bumped on each user zoom, so the track re-checks its axis against the
  // range it is given (a controlled parent may reject the zoom).
  const [zoomEpoch, setZoomEpoch] = useState(0);
  const hasIntervalClick = Boolean(onIntervalClick);
  const hasDepthRangeChange = Boolean(onDepthRangeChange);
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

  // Multi-assay: one numeric series per selected column, seeded from the track
  // property + other numeric columns when `multiProps` is not supplied.
  const series = useMemo(() => {
    if (!isMulti) return null;
    const requested = Array.isArray(track.multiProps)
      ? track.multiProps.filter((property) => numericCols.includes(property))
      : [];
    const seed = numericCols.includes(track.property) ? [track.property] : [];
    const properties = requested.length ? requested : [...new Set([...seed, ...numericCols])].slice(0, 3);
    return properties
      .map((property) => ({ property, points: buildIntervalPoints(hole, property, false) }))
      .filter((entry) => entry.points.length);
  }, [hole, isMulti, numericCols, track.multiProps, track.property]);

  // Colour-by: join the numeric track to a separate categorical column's
  // intervals at their mid-depths. Only for single numeric tracks.
  const colorBy = useMemo(() => {
    if (isMulti || isCategorical) return null;
    const column = track.colorBy && categoricalCols.includes(track.colorBy) ? track.colorBy : '';
    if (!column) return null;
    const segments = buildIntervalPoints(hole, column, true);
    return segments.length ? { property: column, segments } : null;
  }, [hole, isMulti, isCategorical, categoricalCols, track.colorBy]);

  const plotConfig = useMemo(() => {
    // Point log renders the categorical interval points (category in `val`,
    // mid-depth in `z`) via the structural builder instead of bands.
    const nextConfig = chartType === 'point-log' && isCategorical
      ? buildPointLogConfig({
          rows: points,
          depthKey: 'z',
          categoryKey: 'val',
          template: resolveTemplate(template),
        })
      : buildPlotConfig({
          points,
          isCategorical,
          property: track.label || track.property,
          chartType,
          colourMap: track.colourMap,
          template: resolveTemplate(template),
          meta,
          colorBy,
          series,
          metaByProperty: propertyMeta,
          logScale: track.logScale === true,
          stepped: track.stepped === true,
          fillArea: track.fillArea === true,
          startFromZero: track.startFromZero === true,
          // Hatch categorical bands with the built-in lithology patterns on opt-in.
          patternMap: isCategorical && track.usePatterns === true ? 'lithology' : undefined,
        });
    // The depth range is applied when drawing and by relayout afterwards, so
    // zooming does not rebuild the traces.
    return { data: nextConfig.data, layout: nextConfig.layout };
  }, [chartType, colorBy, isCategorical, meta, points, propertyMeta, series, template, track.colourMap, track.label, track.logScale, track.stepped, track.fillArea, track.startFromZero, track.property, track.usePatterns]);
  const legendItems = useMemo(
    () => (track.showLegend && isCategorical ? getLegendItems(plotConfig.data) : []),
    [isCategorical, plotConfig.data, track.showLegend]
  );
  const chartOptions = useMemo(
    () => getChartOptions(track.displayType),
    [track.displayType]
  );

  useEffect(() => {
    const target = ref.current;
    if (!target) return undefined;

    if (!plotConfig.data.length) {
      target.replaceChildren(document.createTextNode(`No data for ${trackLabel}`));
      return undefined;
    }

    const handleClick = (event) => {
      const point = event?.points?.[0];
      if (!point) return;
      const cd = Array.isArray(point.customdata) ? point.customdata : [];
      // customdata layouts: stacked-assay traces store [trueValue, from, to]
      // (one series per assay); composition stores [rawValue, pct, from, to];
      // every other interval track stores [from, to, ...]. Two-curve and
      // point-log traces carry no interval customdata — report the clicked
      // depth as a zero-length interval.
      const handleIntervalClick = onIntervalClickRef.current;
      if (!handleIntervalClick) return;
      let from = cd[0];
      let to = cd[1];
      let value = isCategorical ? point.data?.name : point.x;
      let property = track.property;
      if (isStackedAssay) {
        [value, from, to] = cd;
        property = point.data?.name || track.property;
      } else if (chartType === 'composition') {
        [value, , from, to] = cd;
        property = point.data?.name || track.property;
      } else if (chartType === 'two-curve' || chartType === 'point-log') {
        from = point.y;
        to = point.y;
        if (chartType === 'two-curve') property = point.data?.name || track.property;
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
      if (!nextRange) {
        // Autoscale (double-click): re-check the axis against the range the
        // track is given.
        if (update?.['yaxis.autorange'] === true) setZoomEpoch((epoch) => epoch + 1);
        return;
      }
      // Events from this track's own relayouts (the shared zoom reaching it,
      // possibly arriving late) are not new changes.
      const pending = programmaticRangesRef.current;
      const own = pending.findIndex((range) => sameDepthRange(range, nextRange));
      if (own >= 0) {
        pending.splice(own, 1);
        return;
      }
      if (sameDepthRange(nextRange, depthRangeRef.current)) return;
      setZoomEpoch((epoch) => epoch + 1);
      if (handleDepthRangeChange) {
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
        plotConfig.data,
        {
          ...applyDepthRange(plotConfig.layout, depthRangeRef.current),
          height,
          title: undefined,
          margin: { ...plotConfig.layout.margin, t: 12 },
        },
        {
          displayModeBar: showModeBar,
          responsive: false,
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
    plotConfig.data,
    plotConfig.layout,
    showModeBar,
    track.id,
    track.property,
    trackLabel,
    isCategorical,
    isStackedAssay,
    chartType,
  ]);

  // Follow depth-range changes (shared zoom across tracks) with a relayout
  // instead of redrawing the traces.
  // The axis is compared with the range the track is given, so a zoom the
  // parent rejected is undone as well.
  const hasData = plotConfig.data.length > 0;
  useEffect(() => {
    const target = ref.current;
    if (!hasData || !target?.layout) return;
    const current = target.layout.yaxis?.range;
    const wanted = depthRange ? toPlotlyDepthRange(depthRange) : plotConfig.layout.yaxis?.range;
    if (wanted && current && current[0] === wanted[0] && current[1] === wanted[1]) return;
    if (!wanted && target.layout.yaxis?.autorange === true) return;
    const update = wanted
      ? { 'yaxis.autorange': false, 'yaxis.range': wanted }
      : { 'yaxis.autorange': true };
    if (wanted) {
      // Bounded: a relayout whose event never arrives must not pile up.
      programmaticRangesRef.current = [...programmaticRangesRef.current.slice(-7), normalizeDepthRange(wanted)];
    }
    try {
      plotLifecycleRef.current.track(Plotly.relayout(target, update));
    } catch (error) {
      console.warn('Plot relayout error', error);
    }
  }, [depthRange, hasData, plotConfig.layout, zoomEpoch]);

  useEffect(() => {
    const target = ref.current;
    if (!target) return undefined;
    return observePlotlyResize(target, Plotly, plotLifecycleRef.current);
  }, []);

  return (
    <section className="baselode-tool-strip-log__track" aria-label={trackLabel}>
      <div className="baselode-tool-strip-log__track-title">{trackLabel}</div>

      {(track.allowPropertySelection || (track.allowChartTypeSelection && chartOptions.length > 1)) && (
        <div className="baselode-tool-strip-log__controls">
          {track.allowPropertySelection && track.propertyOptions.length > 0 && (
            <label className="baselode-tool-strip-log__control">
              <span>Property</span>
              <select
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
            </label>
          )}

          {track.allowChartTypeSelection && chartOptions.length > 1 && (
            <label className="baselode-tool-strip-log__control">
              <span>Chart</span>
              <select
                value={track.chartType}
                onChange={(event) => {
                  onTrackChange?.({
                    ...track,
                    chartType: event.target.value,
                  });
                }}
              >
                {chartOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      <div className="baselode-tool-strip-log__plot" ref={ref} />

      {legendItems.length > 0 && (
        <div className="baselode-tool-strip-log__legend">
          {legendItems.map((item) => (
            <div key={item.label} className="baselode-tool-strip-log__legend-row">
              <span
                className="baselode-tool-strip-log__legend-swatch"
                style={{ backgroundColor: item.color }}
              />
              <span>{item.label}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function BaselodeStripLogToolUI({
  id,
  title,
  subtitle,
  hole,
  tracks,
  height = 420,
  template = 'baselode',
  showModeBar = false,
  propertyOptions,
  propertyMeta,
  deriveMetaFromRows = false,
  allowPropertySelection = false,
  allowChartTypeSelection = false,
  showLegend,
  depthRange,
  defaultDepthRange,
  onPropertyChange,
  onTrackChange,
  onIntervalClick,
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
      selectableProperties,
      classified,
      allowPropertySelection,
      allowChartTypeSelection,
      showLegend,
    })),
    [allowChartTypeSelection, allowPropertySelection, classified, selectableProperties, showLegend, tracks]
  );
  const controlledDepthRange = useMemo(
    () => normalizeDepthRange(depthRange),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by value, so an inline array prop is stable
    [Array.isArray(depthRange) ? depthRange[0] : depthRange, Array.isArray(depthRange) ? depthRange[1] : undefined, Array.isArray(depthRange) ? depthRange.length : 0],
  );
  const initialDepthRange = controlledDepthRange ?? normalizeDepthRange(defaultDepthRange);
  const [trackState, setTrackState] = useState(normalizedInitialTracks);
  const [localDepthRange, setLocalDepthRange] = useState(initialDepthRange);

  useEffect(() => {
    setTrackState(normalizedInitialTracks);
  }, [normalizedInitialTracks]);

  useEffect(() => {
    if (controlledDepthRange) {
      setLocalDepthRange(controlledDepthRange);
    }
  }, [controlledDepthRange?.[0], controlledDepthRange?.[1]]);

  const resolvedDepthRange = controlledDepthRange ?? localDepthRange;

  const isControlledRef = useLatest(Boolean(controlledDepthRange));
  const onDepthRangeChangeRef = useLatest(onDepthRangeChange);
  const handleDepthRangeChange = useCallback((event) => {
    if (!isControlledRef.current && event?.depthRange) {
      setLocalDepthRange((prev) => (sameDepthRange(prev, event.depthRange) ? prev : event.depthRange));
    }
    onDepthRangeChangeRef.current?.(event);
  }, [isControlledRef, onDepthRangeChangeRef]);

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
        selectableProperties,
        classified,
        allowPropertySelection,
        allowChartTypeSelection,
        showLegend,
      });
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

  return (
    <article
      className="baselode-tool-strip-log"
      data-tool-ui-id={id}
      data-baselode-theme={getToolUiThemeName(template)}
      style={getToolUiThemeStyle(template)}
    >
      <header className="baselode-tool-strip-log__header">
        <div>
          <div className="baselode-tool-strip-log__eyebrow">{hole.id}</div>
          <h3>{title || 'Strip log'}</h3>
        </div>
        {subtitle && <p>{subtitle}</p>}
      </header>
      <div className="baselode-tool-strip-log__tracks">
        {trackState.map((track) => (
          <StripLogTrack
            key={track.id || track.property}
            hole={hole}
            track={track}
            classified={classified}
            propertyMeta={resolvedPropertyMeta}
            height={height}
            template={template}
            showModeBar={showModeBar}
            depthRange={resolvedDepthRange}
            onTrackChange={handleTrackChange}
            onIntervalClick={onIntervalClick}
            onDepthRangeChange={handleDepthRangeChange}
          />
        ))}
      </div>
    </article>
  );
}
