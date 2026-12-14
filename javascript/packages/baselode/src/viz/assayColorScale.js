/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import BASELODE_STYLE from '../data/baselode_style.json' with { type: 'json' };

/**
 * Default 10-color palette for assay visualization — a sequential,
 * perceptually uniform magma-style ramp.  Low values fade into a dark
 * scene background, high values jump out as bright cream/gold, which
 * is what you want for grade-style data (and far more legible than a
 * diverging blue↔red palette where half the range is wasted on a
 * meaningless midpoint).
 */
export const ASSAY_COLOR_PALETTE_10 = BASELODE_STYLE.data_colours.assay_ramp;

/**
 * Build an equal-range color scale from numeric values
 * Uses percentile-based binning for better distribution with outliers
 * @param {Array<number>} values - Array of numeric values to analyze
 * @param {Array<string>} colors - Array of color hex strings to use for bins
 * @returns {{min: number|null, max: number|null, step: number|null, bins: Array<{index: number, min: number, max: number, label: string}>, colors: Array<string>}} Color scale object
 */
export function buildEqualRangeColorScale(values = [], colors = ASSAY_COLOR_PALETTE_10) {
  // Filter to finite values and sort
  const finiteValues = values.filter((v) => Number.isFinite(v));
  
  if (!finiteValues.length) {
    return {
      min: null,
      max: null,
      step: null,
      bins: [],
      colors
    };
  }

  const sorted = finiteValues.slice().sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const binCount = colors.length;

  if (max === min) {
    const bins = colors.map((_, index) => ({
      index,
      min,
      max,
      label: `${min}`
    }));
    return {
      min,
      max,
      step: 0,
      bins,
      colors
    };
  }

  // Use percentile-based binning for better distribution
  const edges = [];
  const bins = colors.map((_, index) => {
    const percentileLow = index / binCount;
    const percentileHigh = (index + 1) / binCount;
    const idxLow = Math.floor(percentileLow * sorted.length);
    const idxHigh = Math.min(sorted.length - 1, Math.floor(percentileHigh * sorted.length));
    const lower = sorted[idxLow];
    const upper = index === binCount - 1 ? max : sorted[idxHigh];
    edges.push(lower, upper);
    return { index, min: lower, max: upper };
  });
  const minDecimals = decimalsToSeparate(edges);
  bins.forEach((bin) => { bin.label = formatBinLabel(bin.min, bin.max, minDecimals); });

  const step = (max - min) / binCount;

  return {
    min,
    max,
    step,
    bins,
    colors
  };
}

/**
 * Fewest decimals (on top of the magnitude-based default, capped at 8) at
 * which distinct bin edges print as distinct numbers, e.g. 3 for edges
 * 0.100 and 0.101, 4 for 0.6245 and 0.6255.
 * @private
 */
function decimalsToSeparate(edges) {
  const distinct = [...new Set(edges.filter(Number.isFinite))];
  for (let decimals = 0; decimals < 8; decimals++) {
    const printed = new Set(distinct.map((v) => formatEdge(v, decimals)));
    if (printed.size === distinct.length) return decimals;
  }
  return 8;
}

function formatEdge(v, minDecimals) {
  if (!Number.isFinite(v)) return 'n/a';
  let decimals = 3;
  if (Math.abs(v) >= 1000) decimals = 0;
  else if (Math.abs(v) >= 10) decimals = 1;
  else if (Math.abs(v) >= 0.1) decimals = 2;
  return v.toFixed(Math.max(decimals, minDecimals));
}

/**
 * Format bin label with appropriate precision
 * @private
 */
function formatBinLabel(min, max, minDecimals = 0) {
  return `${formatEdge(min, minDecimals)} – ${formatEdge(max, minDecimals)}`;
}

/**
 * Get the bin index for a value in a color scale
 * @param {number} value - Value to find bin for
 * @param {Object} scale - Color scale object from buildEqualRangeColorScale
 * @returns {number} Bin index (0 to bins.length-1) or -1 if invalid
 */
export function getEqualRangeBinIndex(value, scale) {
  if (!Number.isFinite(value) || !scale || !Array.isArray(scale.bins) || !scale.bins.length) {
    return -1;
  }

  if (scale.max === scale.min) {
    return value === scale.min ? 0 : -1;
  }

  // Find the bin that contains this value
  for (let i = 0; i < scale.bins.length; i += 1) {
    const bin = scale.bins[i];
    if (value >= bin.min && (value <= bin.max || i === scale.bins.length - 1)) {
      return i;
    }
  }

  // Value is out of range
  return -1;
}

/**
 * Get the color for a value using an equal-range color scale
 * @param {number} value - Value to get color for
 * @param {Object} scale - Color scale object from buildEqualRangeColorScale
 * @param {string} fallbackColor - Color to use if value is invalid or out of range
 * @returns {string} Color hex string
 */
export function getEqualRangeColor(value, scale, fallbackColor = '#8b1e3f') {
  const index = getEqualRangeBinIndex(value, scale);
  if (index < 0) return fallbackColor;
  return scale.colors[index] || fallbackColor;
}
