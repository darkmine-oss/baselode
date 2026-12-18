/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useEffect, useRef, useState } from 'react';
import { formatPropertyLabel } from '../data/propertyLabels.js';
import {
  isMultiPropertyChartType,
  LOG_SCALE_CHART_TYPES,
  GRADED_COLOR_BY,
  DISPLAY_CATEGORICAL,
  DISPLAY_NUMERIC,
} from '../data/columnMeta.js';

/**
 * Work out which options a strip-log track's settings menu offers. Shared by
 * the standard strip log (TracePlot) and the Tool UI strip log, so both offer
 * the same options for the same track.
 *
 * @param {Object} options
 * @param {string} options.displayType - The track's display type (numeric, categorical, ...).
 * @param {string} options.chartType - The track's effective chart type.
 * @param {Array} [options.chartOptions] - Chart types the track may switch to.
 * @param {boolean} [options.allowChartType=true] - Offer the chart-type choice
 *   (only when there is more than one chart option).
 * @param {boolean} [options.displayOptions=true] - Offer the display options
 *   (colour, line, log, patterns, start at 0).
 * @param {boolean} [options.stepped] - The track draws stepped lines.
 * @param {boolean} [options.fillArea] - The track shades its line back to zero.
 * @param {string} [options.colorBy] - The selected colour (`GRADED_COLOR_BY` for graded).
 * @param {boolean} [options.logScale] - The track draws a log value axis.
 * @param {boolean} [options.depthWindow] - A depth window decides the depth axis.
 * @param {Array} [options.colorByOptions] - Categorical columns to colour by.
 * @returns {{chartType: boolean, colorBy: boolean, graded: boolean, lineToggles: boolean,
 *   logScale: boolean, patterns: boolean, startFromZero: boolean, any: boolean}}
 */
export function resolveTrackSettings({
  displayType,
  chartType,
  chartOptions = [],
  allowChartType = true,
  displayOptions = true,
  stepped = false,
  fillArea = false,
  colorBy,
  logScale = false,
  depthWindow = false,
  colorByOptions = [],
}) {
  const isMulti = isMultiPropertyChartType(chartType);
  const numeric = displayType === DISPLAY_NUMERIC;
  const isSteppedLine = chartType === 'line' && stepped === true;
  const isFilledLine = chartType === 'line' && fillArea === true;
  // Graded colour keeps a linear axis, so it and log scale are either/or.
  const gradedFits = ['markers', 'markers+line'].includes(chartType);
  const gradedOn = gradedFits && colorBy === GRADED_COLOR_BY;
  const graded = gradedFits && (logScale !== true || gradedOn);
  const settings = {
    chartType: allowChartType && chartOptions.length > 1,
    // Stepped / filled geometry and heat-strip don't compose with colouring.
    colorBy: displayOptions && !isMulti && numeric
      && chartType !== 'heat-strip'
      && !isSteppedLine && !isFilledLine
      && (colorByOptions.length > 0 || graded),
    graded,
    lineToggles: displayOptions && !isMulti && numeric && chartType === 'line',
    logScale: displayOptions && numeric && LOG_SCALE_CHART_TYPES.has(chartType) && !gradedOn,
    patterns: displayOptions && displayType === DISPLAY_CATEGORICAL && chartType === 'categorical',
    // Depth-axis pinning lines up the tracks of a hole when sampling starts
    // down-hole. Offered on every chart-bearing display type, unless a depth
    // window (set or zoomed) already decides the axis.
    startFromZero: displayOptions && !depthWindow,
  };
  settings.any = settings.chartType || settings.colorBy || settings.lineToggles
    || settings.logScale || settings.patterns || settings.startFromZero;
  return settings;
}

function Toggle({ checked, label, onChange }) {
  return (
    <label className="plot-toggle">
      <input type="checkbox" checked={checked === true} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/**
 * The gear button and popover holding a strip-log track's chart type and
 * display options. Closes on outside pointer-down and on Escape.
 *
 * @param {Object} props
 * @param {Object} props.settings - What to offer, from `resolveTrackSettings`.
 * @param {Array} [props.chartOptions] - `{ value, label }` chart types.
 * @param {string} [props.chartType] - The selected chart type.
 * @param {Object} [props.values] - Current `{ colorBy, stepped, fillArea, logScale,
 *   usePatterns, startFromZero }`; `colorBy` may be `GRADED_COLOR_BY`.
 * @param {Array} [props.colorByOptions] - Categorical columns to colour by.
 * @param {Object} [props.propertyMeta] - Per-property label metadata.
 * @param {Object} [props.assays] - Optional assay checklist for multi-property
 *   charts: `{ options, selected, onChange(selected) }`. Shown first in the menu.
 * @param {Function} props.onChange - Called with a patch such as `{ logScale: true }`.
 * @returns {JSX.Element|null}
 */
export function TrackSettingsMenu({
  settings,
  chartOptions = [],
  chartType,
  values = {},
  colorByOptions = [],
  propertyMeta,
  assays,
  onChange,
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!settings?.any && !assays) return null;
  const change = (patch) => onChange && onChange(patch);

  return (
    <div className="plot-card__settings" ref={rootRef}>
      <button
        type="button"
        className={`plot-settings-button${open ? ' open' : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-label="Track settings"
        aria-expanded={open}
        title="Track settings"
      >
        ⚙
      </button>
      {open && (
        <div className="plot-settings-popover" role="menu">
          {assays && (
            <fieldset className="plot-settings-field plot-settings-assays">
              <span>Assays</span>
              {assays.options.map((option) => {
                const checked = assays.selected.includes(option);
                return (
                  <Toggle
                    key={option}
                    checked={checked}
                    label={formatPropertyLabel(option, propertyMeta?.[option])}
                    onChange={(on) => assays.onChange(on
                      ? [...assays.selected, option]
                      : assays.selected.filter((value) => value !== option))}
                  />
                );
              })}
            </fieldset>
          )}
          {settings.chartType && (
            <label className="plot-settings-field">
              <span>Chart</span>
              <select
                className="plot-select plot-select--chart-type"
                value={chartType}
                onChange={(e) => change({ chartType: e.target.value })}
                aria-label="Chart type"
              >
                {chartOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
          )}
          {settings.colorBy && (
            <label className="plot-settings-field">
              <span>Colour</span>
              <select
                className="plot-select plot-select--colorby"
                value={values.colorBy || ''}
                onChange={(e) => change({ colorBy: e.target.value })}
                aria-label="Colour by"
              >
                <option value="">Default</option>
                {settings.graded && (
                  <option value={GRADED_COLOR_BY}>By value (graded)</option>
                )}
                {colorByOptions.map((c) => (
                  <option key={c} value={c}>{formatPropertyLabel(c, propertyMeta?.[c])}</option>
                ))}
              </select>
            </label>
          )}
          {settings.lineToggles && (
            <Toggle checked={values.stepped} label="Stepped" onChange={(stepped) => change({ stepped })} />
          )}
          {settings.lineToggles && (
            <Toggle checked={values.fillArea} label="Fill" onChange={(fillArea) => change({ fillArea })} />
          )}
          {settings.logScale && (
            <Toggle checked={values.logScale} label="Log scale" onChange={(logScale) => change({ logScale })} />
          )}
          {settings.patterns && (
            <Toggle checked={values.usePatterns} label="Hatch patterns" onChange={(usePatterns) => change({ usePatterns })} />
          )}
          {settings.startFromZero && (
            <Toggle checked={values.startFromZero} label="Start at 0" onChange={(startFromZero) => change({ startFromZero })} />
          )}
        </div>
      )}
    </div>
  );
}
