/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import {
  createGeophysicsRaster,
  geophysicsRasterRange,
  getGeophysicsRasterBand,
} from '../data/geophysicsRaster.js';
import {
  createGeophysicsStretchFromSorted,
  geophysicsPaletteStops,
  isGeophysicsValue,
  sortedGeophysicsValues,
  sortedPercentile,
  writeGeophysicsScaleColor,
} from './geophysicsColorScales.js';

export { GEOPHYSICS_PALETTES } from './geophysicsColorScales.js';

export const DEFAULT_GEOPHYSICS_HILLSHADE = Object.freeze({
  enabled: false,
  azimuth: 315,
  altitude: 45,
  strength: 0.65,
  zFactor: 'auto',
});

/**
 * Resolve an ordered low/high range in data units. Values outside the range
 * take the end colours.
 *
 * Kept for callers of the original API; new code should pass
 * `stretch: { mode: 'absolute', min, max }` to {@link renderGeophysicsRaster}.
 */
export function normalizeGeophysicsClipRange(raster, clipRange = null, band = 1) {
  const range = geophysicsRasterRange(raster, band);
  if (clipRange == null) return range;
  if (!Array.isArray(clipRange) || clipRange.length !== 2) {
    throw new TypeError('clipRange must be a [low, high] tuple.');
  }
  const low = Number(clipRange[0]);
  const high = Number(clipRange[1]);
  if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low) {
    throw new RangeError('clipRange requires two finite values where high is greater than low.');
  }
  return [low, high];
}

function asRaster(raster) {
  return raster?.bandCount ? raster : createGeophysicsRaster(raster);
}

/**
 * Unscaled east and north gradients of one band, flat and row-major, NaN
 * where the cell is missing. The same differences as
 * `geophysicsMapGradients` (zFactor 1) without a pair array per cell; a
 * hillshade needs them once per band, not once per sun position.
 *
 * @param {object} raster
 * @param {number} [band=1]
 * @returns {{east: Float64Array, north: Float64Array, width: number, height: number}}
 */
export function geophysicsBandGradients(raster, band = 1) {
  const normalized = asRaster(raster);
  const values = getGeophysicsRasterBand(normalized, band);
  const { width, height, nodata } = normalized;
  const [a, b, , d, e] = normalized.transform;
  const determinant = a * e - b * d;
  if (determinant === 0) throw new RangeError('raster transform is degenerate');
  const east = new Float64Array(width * height).fill(NaN);
  const north = new Float64Array(width * height).fill(NaN);
  const at = (row, column) => {
    if (row < 0 || column < 0 || row >= height || column >= width) return null;
    const value = values[row][column];
    return isGeophysicsValue(value, nodata) ? value : null;
  };
  // Central difference, or one-sided where a neighbour is off the grid or
  // missing (as geophysicsMapGradients and Python's processing._difference).
  const difference = (centre, low, high) => {
    const spacing = (low === null ? 0 : 1) + (high === null ? 0 : 1);
    return spacing ? ((high ?? centre) - (low ?? centre)) / spacing : 0;
  };
  for (let row = 0; row < height; row += 1) {
    const cells = values[row];
    for (let column = 0; column < width; column += 1) {
      const value = cells[column];
      if (!isGeophysicsValue(value, nodata)) continue;
      const perColumn = difference(value, at(row, column - 1), at(row, column + 1));
      const perRow = difference(value, at(row - 1, column), at(row + 1, column));
      east[row * width + column] = (e * perColumn - d * perRow) / determinant;
      north[row * width + column] = (a * perRow - b * perColumn) / determinant;
    }
  }
  return { east, north, width, height };
}

/**
 * Automatic vertical exaggeration from gradients: scales the 95th-percentile
 * gradient to a 45° slope.
 *
 * @param {{east: Float64Array, north: Float64Array}} gradients - from {@link geophysicsBandGradients}
 * @returns {number}
 */
export function geophysicsZFactorFromGradients(gradients) {
  const { east, north } = gradients;
  const magnitudes = [];
  for (let i = 0; i < east.length; i += 1) {
    if (!Number.isNaN(east[i])) magnitudes.push(Math.hypot(east[i], north[i]));
  }
  if (magnitudes.length === 0) return 1;
  const reference = sortedPercentile(Float64Array.from(magnitudes).sort(), 95);
  return reference > 0 ? 1 / reference : 1;
}

/**
 * Illumination (0..1, NaN where missing) for one sun position, from
 * gradients, flat and row-major.
 *
 * @param {{east: Float64Array, north: Float64Array}} gradients - from {@link geophysicsBandGradients}
 * @param {{azimuth?: number, altitude?: number, zFactor: number}} options
 * @returns {Float64Array}
 */
export function geophysicsShadeFromGradients(gradients, options) {
  const azimuth = Number(options.azimuth ?? DEFAULT_GEOPHYSICS_HILLSHADE.azimuth);
  const altitude = Number(options.altitude ?? DEFAULT_GEOPHYSICS_HILLSHADE.altitude);
  if (!(altitude > 0 && altitude <= 90)) throw new RangeError('altitude must be greater than 0 and at most 90 degrees.');
  const zFactor = Number(options.zFactor);
  if (!(zFactor > 0)) throw new RangeError("zFactor must be positive or 'auto'.");
  const zenith = (90 - altitude) * Math.PI / 180;
  const azimuthRadians = (360 - azimuth + 90) * Math.PI / 180;
  const { east, north } = gradients;
  const shade = new Float64Array(east.length);
  for (let i = 0; i < east.length; i += 1) {
    if (Number.isNaN(east[i])) { shade[i] = NaN; continue; }
    // Horn/ESRI convention: dz/dy is measured southwards.
    const dzdx = east[i] * zFactor;
    const dzdy = -(north[i] * zFactor);
    const slope = Math.atan(Math.hypot(dzdx, dzdy));
    const aspect = Math.atan2(dzdy, -dzdx);
    const intensity = Math.cos(zenith) * Math.cos(slope)
      + Math.sin(zenith) * Math.sin(slope) * Math.cos(azimuthRadians - aspect);
    shade[i] = Math.max(0, Math.min(1, intensity));
  }
  return shade;
}

/**
 * Automatic vertical exaggeration: scales the 95th-percentile gradient to a
 * 45° slope so relief is comparable whatever the data units (nT, mGal, m).
 * Matches Python's `baselode.geophysics.hillshade_z_factor`.
 *
 * @param {object} raster
 * @param {number} [band=1]
 * @returns {number}
 */
export function geophysicsHillshadeZFactor(raster, band = 1) {
  return geophysicsZFactorFromGradients(geophysicsBandGradients(raster, band));
}

/**
 * Compute an illumination grid (0..1) for one band. Azimuth is degrees
 * clockwise from north; altitude is degrees above the horizon; `zFactor` is
 * a vertical exaggeration or `'auto'`. Missing cells are NaN.
 *
 * @param {object} raster
 * @param {{band?: number, azimuth?: number, altitude?: number, zFactor?: number|'auto'}} [options]
 * @returns {number[][]}
 */
export function geophysicsHillshade(raster, options = {}) {
  const normalized = asRaster(raster);
  const altitude = Number(options.altitude ?? DEFAULT_GEOPHYSICS_HILLSHADE.altitude);
  if (!(altitude > 0 && altitude <= 90)) throw new RangeError('altitude must be greater than 0 and at most 90 degrees.');
  const gradients = geophysicsBandGradients(normalized, options.band ?? 1);
  const requested = options.zFactor ?? DEFAULT_GEOPHYSICS_HILLSHADE.zFactor;
  const zFactor = requested === 'auto' ? geophysicsZFactorFromGradients(gradients) : Number(requested);
  const shade = geophysicsShadeFromGradients(gradients, { ...options, zFactor });
  const rows = [];
  for (let row = 0; row < normalized.height; row += 1) {
    rows.push(Array.from(shade.subarray(row * normalized.width, (row + 1) * normalized.width)));
  }
  return rows;
}

/**
 * The stretch a render uses: `stretch`, or the legacy absolute `clipRange`,
 * or the default relative stretch.
 *
 * @param {object} raster
 * @param {object} [options] - `{band, stretch, clipRange}` as for {@link renderGeophysicsRaster}
 * @returns {object|undefined}
 */
export function resolveGeophysicsRenderStretch(raster, options = {}) {
  if (options.stretch || !options.clipRange) return options.stretch;
  const [min, max] = normalizeGeophysicsClipRange(raster, options.clipRange, options.band ?? 1);
  return { mode: 'absolute', min, max };
}

/**
 * Colour-scale position (0..1, NaN where missing) of every cell of one band,
 * flat and row-major: the stretch applied once, so a palette or shading
 * change need not apply it again.
 *
 * @param {object} raster
 * @param {number} band
 * @param {{toRatio: (value: number) => number}} scale - from createGeophysicsStretch
 * @returns {Float64Array}
 */
export function geophysicsBandRatios(raster, band, scale) {
  const normalized = asRaster(raster);
  const values = getGeophysicsRasterBand(normalized, band);
  const { width, height } = normalized;
  const ratios = new Float64Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const cells = values[row];
    for (let column = 0; column < width; column += 1) {
      ratios[row * width + column] = scale.toRatio(cells[column]);
    }
  }
  return ratios;
}

/**
 * Canvas ImageData-compatible RGBA bytes from colour-scale positions and
 * (optionally) illumination: the last stage of {@link renderGeophysicsRaster}.
 *
 * @param {Float64Array} ratios - from {@link geophysicsBandRatios}
 * @param {Float64Array|null} shade - from {@link geophysicsShadeFromGradients}, or null
 * @param {{palette?: string, reversePalette?: boolean, strength?: number}} [options]
 * @returns {Uint8ClampedArray}
 */
export function colorGeophysicsRatios(ratios, shade, options = {}) {
  const stops = geophysicsPaletteStops(options.palette ?? 'viridis');
  const reverse = Boolean(options.reversePalette);
  const strength = Math.max(0, Math.min(1, Number(options.strength ?? DEFAULT_GEOPHYSICS_HILLSHADE.strength)));
  const pixels = new Uint8ClampedArray(ratios.length * 4);
  for (let cell = 0; cell < ratios.length; cell += 1) {
    const ratio = ratios[cell];
    if (Number.isNaN(ratio)) continue;
    const illumination = shade ? (1 - strength) + strength * shade[cell] : 1;
    writeGeophysicsScaleColor(stops, ratio, reverse, pixels, cell * 4, illumination);
    pixels[cell * 4 + 3] = 255;
  }
  return pixels;
}

/**
 * Convert one raster band into Canvas ImageData-compatible RGBA bytes.
 *
 * @param {object} raster
 * @param {object} [options]
 * @param {number} [options.band=1]
 * @param {string} [options.palette='viridis']
 * @param {boolean} [options.reversePalette=false]
 * @param {object} [options.stretch] - `{mode: 'relative', low, high}` (default 2/98),
 *   `{mode: 'absolute', min, max}` or `{mode: 'equalize'}`.
 * @param {[number, number]} [options.clipRange] - Legacy absolute range; used when
 *   `stretch` is absent.
 * @param {object} [options.hillshade] - `{enabled, azimuth, altitude, strength, zFactor}`.
 * @returns {{data: Uint8ClampedArray, width: number, height: number, range: [number, number],
 *   scale: object, zFactor: number|null}}
 *   `range` is the data values at the ends of the colour scale; `scale` maps
 *   values to colour positions and back (for colour bars).
 */
export function renderGeophysicsRaster(raster, options = {}) {
  const normalized = asRaster(raster);
  const bandIndex = options.band ?? 1;
  const palette = options.palette ?? 'viridis';
  geophysicsPaletteStops(palette);
  const stretch = resolveGeophysicsRenderStretch(normalized, options);
  const scale = createGeophysicsStretchFromSorted(
    sortedGeophysicsValues(getGeophysicsRasterBand(normalized, bandIndex).flat(), normalized.nodata),
    stretch,
    normalized.nodata,
  );
  const hillshade = { ...DEFAULT_GEOPHYSICS_HILLSHADE, ...(options.hillshade ?? {}) };
  let zFactor = null;
  let shade = null;
  if (hillshade.enabled) {
    const gradients = geophysicsBandGradients(normalized, bandIndex);
    zFactor = hillshade.zFactor === 'auto' ? geophysicsZFactorFromGradients(gradients) : Number(hillshade.zFactor);
    shade = geophysicsShadeFromGradients(gradients, { ...hillshade, zFactor });
  }
  const data = colorGeophysicsRatios(geophysicsBandRatios(normalized, bandIndex, scale), shade, {
    palette,
    reversePalette: options.reversePalette,
    strength: hillshade.strength,
  });
  return {
    data,
    width: normalized.width,
    height: normalized.height,
    range: scale.limits,
    scale,
    zFactor,
  };
}
