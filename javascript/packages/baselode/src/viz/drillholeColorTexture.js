/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import BASELODE_STYLE from '../data/baselode_style.json' with { type: 'json' };
import { ASSAY_COLOR_PALETTE_10, buildEqualRangeColorScale, getEqualRangeBinIndex } from './assayColorScale.js';

/** Default colour for depths with no interval data */
export const NO_DATA_COLOR = BASELODE_STYLE.data_colours.no_data;
/** Colour used by the "has assay data" presence mode */
export const PRESENCE_COLOR = BASELODE_STYLE.data_colours.presence;
/** Default number of texels per hole row in the interval texture */
export const DEFAULT_DEPTH_TEXELS = 1024;
// The finest depth resolution: below 2^23 the shader's 32-bit float texel
// arithmetic (including its half-texel margins) is exact.
export const MAX_DEPTH_TEXELS = 4194304;
/** Width of the colour ramp texture */
export const RAMP_WIDTH = 256;
/**
 * Rows of the per-hole GPU textures wrap at this width, so their height
 * grows with the hole count / 4096 rather than reaching the GPU's maximum
 * texture size (often 4096-16384) at that many holes.
 */
export const PACKED_TEXTURE_WIDTH = 4096;

/**
 * Size of a 2D texture holding `count` texels in rows of up to `maxWidth`.
 * @param {number} count
 * @param {number} [maxWidth]
 * @returns {{width: number, height: number}}
 */
export function packedTextureSize(count, maxWidth = PACKED_TEXTURE_WIDTH) {
  const n = Math.max(1, count);
  const width = Math.min(n, Math.max(1, Math.floor(maxWidth)));
  return { width, height: Math.ceil(n / width) };
}

/**
 * Width of the per-hole textures (hole data and interval layout): hole i
 * is texel (i % width, floor(i / width)) in both. At most
 * PACKED_TEXTURE_WIDTH, and never wider than the GPU allows.
 * @param {number} [maxTextureSize] - the GPU's limit
 * @returns {number}
 */
export function holeTextureWidth(maxTextureSize) {
  const limit = Math.floor(maxTextureSize);
  return limit >= 1 ? Math.min(PACKED_TEXTURE_WIDTH, limit) : PACKED_TEXTURE_WIDTH;
}

/**
 * Produce a deterministic float in [0, 1) from an input string (FNV-1a hash)
 */
export function seededUnit(input) {
  const text = `${input ?? ''}`;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

/**
 * Get a deterministic hex colour for a categorical value using FNV-1a hash → HSL
 */
export function getCategoryHexColor(category) {
  if (!category || !String(category).trim()) return NO_DATA_COLOR;
  const h = seededUnit(String(category).toLowerCase().trim());
  return '#' + new THREE.Color().setHSL(h, 0.70, 0.50).getHexString();
}

/**
 * Base colour for a hole when no attribute is selected: golden-angle hue walk
 * so neighbouring holes are always distinguishable.
 * @param {number} index
 * @returns {THREE.Color}
 */
export function holeBaseColor(index) {
  const hue = ((index * 137.5) % 360) / 360;
  // The palette describes display colours. Keep the working colour linear,
  // just like an explicit hex colour from an assay or lithology palette.
  return new THREE.Color().setHSL(hue, 0.62, 0.52, THREE.SRGBColorSpace);
}

/**
 * Normalise hole key to lowercase trimmed string for case-insensitive matching
 */
export function normalizeHoleKey(value) {
  return `${value ?? ''}`.trim().toLowerCase();
}

/**
 * Build a normalised-key lookup once so per-hole resolution is O(1) even
 * when the caller's keys are not normalised.
 */
function makeIntervalResolver(intervalsByHole) {
  if (!intervalsByHole) return () => [];
  const byNorm = new Map();
  Object.keys(intervalsByHole).forEach((key) => {
    const list = intervalsByHole[key];
    if (Array.isArray(list) && list.length) byNorm.set(normalizeHoleKey(key), list);
  });
  return (holeId) => {
    const exact = intervalsByHole[holeId];
    if (Array.isArray(exact) && exact.length) return exact;
    return byNorm.get(normalizeHoleKey(holeId)) || [];
  };
}

/**
 * Work out which colouring mode a set of render options implies.
 * @returns {'none'|'presence'|'numeric'|'categorical'}
 */
export function resolveColorMode({ selectedAssayVariable = '', isCategoricalVariable = false } = {}) {
  if (!selectedAssayVariable) return 'none';
  if (selectedAssayVariable === '__HAS_ASSAY__') return 'presence';
  return isCategoricalVariable ? 'categorical' : 'numeric';
}

/**
 * Parse a CSS hex colour into [r, g, b] bytes.
 */
export function hexToRgbBytes(hex) {
  const s = String(hex || '').trim().replace('#', '');
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  const n = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [156, 163, 175];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Build everything needed to colour the merged drillhole mesh for one
 * attribute: a float interval texture (one row per hole, x = normalised
 * measured depth), a 256-wide colour ramp, and a legend that matches.
 *
 * @param {Array<object>} holesMeta - hole metadata from buildDrillholeTubeGeometry
 * @param {object} options
 * @param {'none'|'presence'|'numeric'|'categorical'} [options.mode]
 * @param {object|null} [options.intervalsByHole] - { holeId: [{from, to, value}] }
 * @param {string[]} [options.palette] - hex colours for numeric ramps
 * @param {'quantile'|'linear'|'log'} [options.scaleMode='quantile']
 * @param {boolean} [options.continuous=false] - smooth ramp (linear/log only)
 * @param {number} [options.bins] - bin count for binned numeric modes (default palette length)
 * @param {object|null} [options.categoryColorMap] - { category: hex }
 * @param {string[]} [options.categoryOrder] - explicit category ordering
 * @param {number} [options.depthTexels=1024] - texels per hole, 16 to
 *   MAX_DEPTH_TEXELS (4,194,304; a finer request is reduced to it, with a warning)
 * @param {boolean} [options.exactDepthTexels=false] - paint at `depthTexels`
 *   even below 16 (to downsample a layer too large for the GPU; see
 *   packIntervalLayer's `rebuild`)
 * @param {string} [options.variable] - label for the legend
 * @returns {object} colour layer descriptor
 */
export function buildDrillholeColorLayer(holesMeta, options = {}) {
  const mode = options.mode || 'none';
  const requested = Math.max(options.exactDepthTexels ? 1 : 16, Math.floor(options.depthTexels || DEFAULT_DEPTH_TEXELS));
  const width = Math.min(requested, MAX_DEPTH_TEXELS);
  if (width < requested) {
    console.warn(`Baselode drillholes: colour depth resolution reduced from ${requested} to ${width} texels per hole, the finest the GPU lookup addresses exactly`);
  }
  const height = Math.max(1, holesMeta.length);
  const palette = Array.isArray(options.palette) && options.palette.length ? options.palette : ASSAY_COLOR_PALETTE_10;

  const layer = {
    mode,
    variable: options.variable || '',
    width,
    height,
    intervalData: null,
    rampBytes: null,
    rampContinuous: false,
    legend: { mode, variable: options.variable || '', entries: [] },
    scale: null,
    categories: [],
    noDataColor: NO_DATA_COLOR,
  };

  if (mode === 'none') {
    layer.legend.entries = [];
    return layer;
  }

  const data = new Float32Array(width * height).fill(-1);
  layer.intervalData = data;
  const intervalsFor = makeIntervalResolver(options.intervalsByHole);

  if (mode === 'presence') {
    holesMeta.forEach((hole) => {
      const intervals = intervalsFor(hole.id);
      paintIntervals(data, hole, width, intervals, () => 1);
    });
    layer.rampBytes = solidRamp(PRESENCE_COLOR);
    layer.legend.entries = [
      { color: PRESENCE_COLOR, label: 'Has assay data' },
      { color: NO_DATA_COLOR, label: 'No assay data' },
    ];
    return layer;
  }

  if (mode === 'categorical') {
    const seen = new Set();
    const perHole = holesMeta.map((hole) => {
      const intervals = intervalsFor(hole.id);
      intervals.forEach((iv) => {
        const v = iv?.value;
        if (v != null && String(v).trim() !== '') seen.add(String(v).trim());
      });
      return intervals;
    });
    const categories = Array.isArray(options.categoryOrder) && options.categoryOrder.length
      ? options.categoryOrder.filter((c) => seen.has(c)).concat([...seen].filter((c) => !options.categoryOrder.includes(c)).sort())
      : [...seen].sort();
    const catIndex = new Map(categories.map((c, i) => [c, i]));
    const count = Math.max(1, categories.length);
    holesMeta.forEach((hole, i) => {
      paintIntervals(data, hole, width, perHole[i], (iv) => {
        const key = iv?.value == null ? '' : String(iv.value).trim();
        const idx = catIndex.get(key);
        return idx === undefined ? -1 : (idx + 0.5) / count;
      });
    });
    const colours = categories.map((c) => options.categoryColorMap?.[c] || getCategoryHexColor(c));
    layer.categories = categories;
    layer.rampBytes = steppedRamp(colours);
    layer.legend.entries = categories.map((c, i) => ({ color: colours[i], label: c, category: c }));
    return layer;
  }

  // numeric
  const values = [];
  const perHole = holesMeta.map((hole) => {
    const intervals = intervalsFor(hole.id);
    intervals.forEach((iv) => {
      const v = intervalNumber(iv?.value);
      if (Number.isFinite(v)) values.push(v);
    });
    return intervals;
  });
  let scaleMode = options.scaleMode || 'quantile';
  // A log scale needs at least one positive value; otherwise fall back to
  // linear rather than producing NaN texels and an empty legend.
  if (scaleMode === 'log' && !values.some((v) => v > 0)) scaleMode = 'linear';
  const continuous = Boolean(options.continuous) && scaleMode !== 'quantile';
  const binCount = Math.max(2, Math.floor(options.bins || palette.length));
  const binColours = resamplePalette(palette, binCount);

  if (!values.length) {
    layer.rampBytes = steppedRamp(binColours);
    layer.legend.entries = [{ color: NO_DATA_COLOR, label: 'No data' }];
    return layer;
  }

  let min = Infinity, max = -Infinity;
  values.forEach((v) => { if (v < min) min = v; if (v > max) max = v; });

  let toNorm;
  if (scaleMode === 'quantile') {
    const scale = buildEqualRangeColorScale(values, binColours);
    layer.scale = scale;
    toNorm = (v) => {
      const bin = getEqualRangeBinIndex(v, scale);
      return bin < 0 ? -1 : (bin + 0.5) / binCount;
    };
    layer.rampBytes = steppedRamp(binColours);
    // Repeated values collapse quantile bins; list only bins a value lands in.
    // Upper edges are observed values and a value takes the first bin that
    // holds it, so a bin is reachable exactly when its upper edge rises.
    layer.legend.entries = scale.bins
      .map((bin, i) => ({ color: binColours[i], label: bin.label, min: bin.min, max: bin.max }))
      .filter((bin, i, all) => i === 0 || bin.max > all[i - 1].max);
  } else if (scaleMode === 'log') {
    let floor = Infinity;
    values.forEach((v) => { if (v > 0 && v < floor) floor = v; });
    if (floor >= max) floor = max / 10; // a single positive value still gets a usable range
    const lo = Math.log10(floor);
    const hi = Math.log10(Math.max(max, floor * 10));
    const span = Math.max(hi - lo, 1e-9);
    toNorm = (v) => clamp01((Math.log10(Math.max(v, floor)) - lo) / span);
    layer.scale = { min: floor, max, mode: 'log' };
    layer.legend.scaleMode = 'log';
    layer.rampBytes = continuous ? interpolatedRamp(palette) : steppedRamp(binColours);
    layer.rampContinuous = continuous;
    layer.legend.entries = logLegend(floor, max, binCount, binColours, continuous, palette);
  } else {
    const span = Math.max(max - min, 1e-12);
    toNorm = (v) => clamp01((v - min) / span);
    layer.scale = { min, max, mode: 'linear' };
    layer.legend.scaleMode = 'linear';
    layer.rampBytes = continuous ? interpolatedRamp(palette) : steppedRamp(binColours);
    layer.rampContinuous = continuous;
    layer.legend.entries = linearLegend(min, max, binCount, binColours, continuous, palette);
  }

  holesMeta.forEach((hole, i) => {
    paintIntervals(data, hole, width, perHole[i], (iv) => {
      const v = intervalNumber(iv?.value);
      return Number.isFinite(v) ? toNorm(v) : -1;
    });
  });
  return layer;
}

/**
 * Pack a colour layer's interval rows for the GPU. Each hole's row is stored
 * at the coarsest stride at which it is still exact (the stride divides the
 * row width and every change of value falls on a multiple of it), so a hole
 * with one value takes one texel and a hole with no data takes none; rows are laid
 * end to end in a texture `maxTextureSize` wide at most. A layout entry per
 * hole (start column, start row, texel count, stride) locates its row; a
 * hole's texel for normalised depth `md` is the full row's texel
 * `floor(md * layer.width)` divided by the stride, so the lookup rounds
 * exactly as the full row's does.
 *
 * Values are half floats when every value picks the same ramp texel as at
 * full precision on a stepped ramp, else 32-bit floats (always for a
 * continuous ramp, whose filtering shows sub-texel differences).
 *
 * Only if the packed rows still exceed `maxTextureSize` rows is the layer
 * itself downsampled to a coarser depth resolution, which is lossy: the
 * returned `layer` is then a reduced copy (`downsampledFrom` gives the
 * original width) and is what every level of detail should draw.
 *
 * When the layer fits the GPU as it is (one texture row per hole) and the
 * packed texture plus its layout would not take fewer bytes, nothing is
 * packed: the result has `rectangular: true`, `layout: null`, and `data`
 * is the layer's own buffer, for {@link createRectangularIntervalTextures}.
 *
 * @param {object} layer - from buildDrillholeColorLayer
 * @param {object} [opts]
 * @param {number} [opts.maxTextureSize=4096] - the GPU's limit
 * @param {number} [opts.holeTextureWidth] - width of the per-hole textures
 *   (default {@link holeTextureWidth} of `maxTextureSize`)
 * @param {function(number): object} [opts.rebuild] - builds the layer again
 *   at a given depth resolution (buildDrillholeColorLayer with that
 *   `depthTexels`), so a downsample paints the intervals exactly as at that
 *   resolution; without it the layer's own texels are reduced (each reduced
 *   texel takes the first texel with data that it spans)
 * @returns {{layer: object, data: Float32Array|Uint16Array, width: number,
 *   height: number, halfFloat: boolean, layout: Float32Array,
 *   layoutWidth: number, layoutHeight: number, texels: Uint32Array,
 *   lossy: boolean, rectangular: boolean}|null}
 */
export function packIntervalLayer(layer, opts = {}) {
  if (!layer?.intervalData) return null;
  const maxSize = Math.max(1, Math.floor(opts.maxTextureSize || PACKED_TEXTURE_WIDTH));
  let source = layer;
  let { texels, total } = exactRowTexels(source);
  let size = packedTextureSize(total, maxSize);
  for (let width = layer.width; size.height > maxSize && width > 1;) {
    // Each coarser resolution comes from the original intervals (or the
    // original layer), so the rounding of repeated halvings does not compound.
    width = Math.ceil(width / 2);
    const rebuilt = opts.rebuild ? opts.rebuild(width) : null;
    source = rebuilt?.intervalData && rebuilt.width === width && rebuilt.height === layer.height
      ? { ...rebuilt, downsampledFrom: layer.width }
      : downsampleColorLayer(layer, width, layer.width);
    ({ texels, total } = exactRowTexels(source));
    size = packedTextureSize(total, maxSize);
  }
  // The narrowest width that still needs only this many rows: no more
  // padding than one partial row.
  if (size.height <= maxSize) size = { width: Math.max(1, Math.ceil(total / size.height)), height: size.height };

  const full = source.width;
  const holes = source.height;
  const rows = source.intervalData;
  const layoutSize = packedTextureSize(holes, opts.holeTextureWidth || holeTextureWidth(maxSize));
  const layoutBytes = layoutSize.width * layoutSize.height * 16; // RGBA float
  // The rows as they are: one 32-bit float texture row per hole.
  const fitsAsRows = source === layer && full <= maxSize && holes <= maxSize;
  const rowsBytes = full * holes * 4;
  const rectangular = () => ({
    layer, data: rows, width: full, height: holes, halfFloat: false,
    layout: null, layoutWidth: 0, layoutHeight: 0,
    texels: new Uint32Array(holes).fill(full), lossy: false, rectangular: true,
  });
  // Not smaller even at the cheapest storage this layer could get (32-bit
  // floats for a continuous ramp, else half floats): keep the rows as they
  // are, without building the packing first.
  const leastBytesPerTexel = source.rampContinuous ? 4 : 2;
  if (fitsAsRows && size.width * size.height * leastBytesPerTexel + layoutBytes >= rowsBytes) return rectangular();

  // Every row at full width with no padding: the packed texels are the
  // layer's own buffer in order, so share it rather than copy it.
  const sameAsSource = rows instanceof Float32Array && total === full * holes && size.width * size.height === total;
  let data = sameAsSource ? rows : new Float32Array(size.width * size.height);
  const layout = new Float32Array(layoutSize.width * layoutSize.height * 4);
  let offset = 0;
  for (let h = 0; h < holes; h += 1) {
    const count = texels[h];
    layout[h * 4] = offset % size.width;
    layout[h * 4 + 1] = Math.floor(offset / size.width);
    layout[h * 4 + 2] = count;
    if (count === 0) continue;
    layout[h * 4 + 3] = full / count;
    if (!sameAsSource) {
      const base = h * full;
      const stride = full / count;
      for (let i = 0; i < count; i += 1) data[offset + i] = rows[base + i * stride];
    }
    offset += count;
  }
  const half = source.rampContinuous ? null : toHalfFloatIfExact(data, offset);
  const halfFloat = half !== null;
  if (halfFloat) data = half;
  if (fitsAsRows && data.byteLength + layoutBytes >= rowsBytes) return rectangular();
  return {
    layer: source, data, width: size.width, height: size.height, halfFloat,
    layout, layoutWidth: layoutSize.width, layoutHeight: layoutSize.height,
    texels, lossy: source !== layer, rectangular: false,
  };
}

// Texels each hole needs at its coarsest exact stride: the greatest common
// divisor of the row width and every position where the value changes, so
// full / stride is a whole count and every change falls on a texel edge. A
// row of one value takes one texel; a row with no data takes none.
function exactRowTexels(layer) {
  const full = layer.width;
  const holes = layer.height;
  const rows = layer.intervalData;
  const texels = new Uint32Array(holes);
  let total = 0;
  for (let h = 0; h < holes; h += 1) {
    const base = h * full;
    let stride = full;
    for (let x = 1; x < full && stride > 1; x += 1) {
      if (rows[base + x] !== rows[base + x - 1]) stride = greatestCommonDivisor(stride, x);
    }
    if (stride === full && rows[base] < 0) continue; // no data anywhere: no texels
    texels[h] = full / stride;
    total += texels[h];
  }
  return { texels, total };
}

function greatestCommonDivisor(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

// A copy of the layer at a coarser depth resolution. Texel x spans source
// texels floor(x * width / newWidth) up to ceil((x + 1) * width / newWidth),
// integer indices, and takes the first of them that has data (no data only
// if none has), so - as when an interval is painted at the coarser width,
// covering every texel it touches - no interval disappears.
function downsampleColorLayer(layer, newWidth, originalWidth) {
  const full = layer.width;
  const holes = layer.height;
  const rows = layer.intervalData;
  const data = new Float32Array(newWidth * holes);
  for (let h = 0; h < holes; h += 1) {
    const base = h * full;
    for (let x = 0; x < newWidth; x += 1) {
      const start = Math.floor((x * full) / newWidth);
      const end = Math.min(full, Math.ceil(((x + 1) * full) / newWidth));
      let value = rows[base + start];
      for (let i = start + 1; value < 0 && i < end; i += 1) value = rows[base + i];
      data[h * newWidth + x] = value;
    }
  }
  return { ...layer, width: newWidth, intervalData: data, downsampledFrom: originalWidth };
}

/**
 * GPU textures for packed interval rows (see {@link packIntervalLayer}).
 * @param {object} packed - from packIntervalLayer
 * @returns {{intervals: THREE.DataTexture, layout: THREE.DataTexture}|null}
 */
export function createIntervalTextures(packed) {
  if (!packed) return null;
  const intervals = nearestDataTexture(new THREE.DataTexture(
    packed.data, packed.width, packed.height, THREE.RedFormat,
    packed.halfFloat ? THREE.HalfFloatType : THREE.FloatType,
  ));
  const layout = nearestDataTexture(new THREE.DataTexture(
    packed.layout, packed.layoutWidth, packed.layoutHeight, THREE.RGBAFormat, THREE.FloatType,
  ));
  return { intervals, layout };
}

/**
 * The layer's interval rows as one texture row per hole (the original,
 * unpacked layout), for renderers without high-precision fragment floats,
 * which cannot address packed texels exactly.
 * @param {object} layer - from buildDrillholeColorLayer
 * @returns {{intervals: THREE.DataTexture, layout: null}|null}
 */
export function createRectangularIntervalTextures(layer) {
  if (!layer?.intervalData) return null;
  return {
    intervals: nearestDataTexture(new THREE.DataTexture(
      layer.intervalData, layer.width, layer.height, THREE.RedFormat, THREE.FloatType,
    )),
    layout: null,
  };
}

function nearestDataTexture(tex) {
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The first `count` values as half floats, or null as soon as one would
 * change colour: on a stepped ramp a value must keep its ramp texel (and
 * sign) after the round trip. (A continuous ramp is linearly filtered, so
 * any change of value can change its colour: callers keep 32-bit floats.)
 */
function toHalfFloatIfExact(values, count) {
  const { toHalfFloat, fromHalfFloat } = THREE.DataUtils;
  const rampTexel = (t) => Math.min(RAMP_WIDTH - 1, Math.max(0, Math.floor(t * RAMP_WIDTH)));
  const half = new Uint16Array(values.length);
  let previous = NaN;
  let previousHalf = 0;
  for (let i = 0; i < count; i += 1) {
    const v = values[i];
    if (v !== previous) { // runs of one value convert once
      const h = toHalfFloat(v);
      const back = fromHalfFloat(h);
      if ((v < 0) !== (back < 0)) return null;
      if (v >= 0 && rampTexel(v) !== rampTexel(back)) return null;
      previous = v;
      previousHalf = h;
    }
    half[i] = previousHalf;
  }
  return half;
}

/**
 * Create the GPU texture for a colour layer's ramp.
 * @param {object} layer - from buildDrillholeColorLayer
 * @returns {THREE.DataTexture}
 */
export function createRampTexture(layer) {
  const bytes = layer?.rampBytes || solidRamp(NO_DATA_COLOR);
  const tex = new THREE.DataTexture(bytes, RAMP_WIDTH, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = layer?.rampContinuous ? THREE.LinearFilter : THREE.NearestFilter;
  tex.minFilter = tex.magFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Per-hole RGBA float texture: rgb = base colour (linear), a = visible flag.
 * @param {Array<object>} holesMeta
 * @param {object} [opts]
 * @param {Set<string>|null} [opts.visibleIds] - null means everything visible
 * @param {Map<string,string>|object|null} [opts.baseColors] - optional explicit hex per hole id
 * @param {number} [opts.width] - texture width, from {@link holeTextureWidth}
 * @returns {Float32Array}
 */
export function buildHoleTextureData(holesMeta, opts = {}) {
  // Hole i is texel i of a packed texture (see holeTextureWidth).
  const { width, height } = packedTextureSize(holesMeta.length, opts.width || PACKED_TEXTURE_WIDTH);
  const data = new Float32Array(width * height * 4);
  const visible = opts.visibleIds instanceof Set ? opts.visibleIds : null;
  holesMeta.forEach((hole, i) => {
    const custom = opts.baseColors instanceof Map ? opts.baseColors.get(hole.id) : opts.baseColors?.[hole.id];
    const c = custom ? new THREE.Color(custom) : holeBaseColor(i);
    data[i * 4] = c.r;
    data[i * 4 + 1] = c.g;
    data[i * 4 + 2] = c.b;
    data[i * 4 + 3] = visible === null || visible.has(hole.id) || visible.has(normalizeHoleKey(hole.id)) ? 1 : 0;
  });
  return data;
}

/**
 * Create the per-hole GPU texture: hole i at texel (i % width, i / width).
 * @param {Float32Array} data - from buildHoleTextureData
 * @param {number} count - hole count
 * @param {number} [textureWidth] - the width buildHoleTextureData used
 */
export function createHoleTexture(data, count, textureWidth = PACKED_TEXTURE_WIDTH) {
  const { width, height } = packedTextureSize(count, textureWidth);
  return nearestDataTexture(new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType));
}

/**
 * CPU-side colour lookup that mirrors the shader exactly.  Used by the
 * fat-line level of detail so the two representations never disagree.
 * @param {object} layer - colour layer
 * @param {number} holeIndex
 * @param {number} mdNorm - normalised depth in [0, 1]
 * @param {THREE.Color} [fallback] - base colour for mode 'none'
 * @returns {[number, number, number]} rgb bytes
 */
export function sampleLayerColorBytes(layer, holeIndex, mdNorm, fallback) {
  if (!layer || layer.mode === 'none' || !layer.intervalData) {
    const c = fallback || holeBaseColor(holeIndex);
    const rgb = c.getHex(THREE.SRGBColorSpace);
    return [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
  }
  const x = Math.min(layer.width - 1, Math.max(0, Math.floor(mdNorm * layer.width)));
  const t = layer.intervalData[holeIndex * layer.width + x];
  if (t < 0) return hexToRgbBytes(NO_DATA_COLOR);
  const ri = Math.min(RAMP_WIDTH - 1, Math.max(0, Math.floor(t * RAMP_WIDTH)));
  return [layer.rampBytes[ri * 4], layer.rampBytes[ri * 4 + 1], layer.rampBytes[ri * 4 + 2]];
}

/**
 * Enumerate constant-colour runs along a hole row of the interval texture.
 * Returns [{ start, end, value }] in normalised depth.
 */
export function intervalRunsForHole(layer, holeIndex) {
  const runs = [];
  if (!layer?.intervalData) return [{ start: 0, end: 1, value: -1 }];
  const w = layer.width;
  const base = holeIndex * w;
  let runStart = 0;
  let current = layer.intervalData[base];
  for (let x = 1; x <= w; x += 1) {
    const v = x < w ? layer.intervalData[base + x] : NaN;
    if (x === w || v !== current) {
      runs.push({ start: runStart / w, end: x / w, value: current });
      runStart = x;
      current = v;
    }
  }
  return runs;
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

function paintIntervals(data, hole, width, intervals, valueOf) {
  if (!intervals?.length) return;
  const base = hole.index * width;
  const { mdMin, length } = hole;
  for (let i = 0; i < intervals.length; i += 1) {
    const iv = intervals[i];
    const from = Number(iv?.from);
    const to = Number(iv?.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
    const v = valueOf(iv);
    if (!Number.isFinite(v)) continue;
    let x0 = Math.floor(((from - mdMin) / length) * width);
    let x1 = Math.ceil(((to - mdMin) / length) * width);
    if (x1 <= x0) x1 = x0 + 1;
    x0 = Math.max(0, x0);
    x1 = Math.min(width, x1);
    for (let x = x0; x < x1; x += 1) data[base + x] = v;
  }
}

// A missing value (null or blank) is no data, not zero.
function intervalNumber(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return NaN;
  return Number(value);
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

function solidRamp(hex) {
  const [r, g, b] = hexToRgbBytes(hex);
  const bytes = new Uint8Array(RAMP_WIDTH * 4);
  for (let i = 0; i < RAMP_WIDTH; i += 1) {
    bytes[i * 4] = r; bytes[i * 4 + 1] = g; bytes[i * 4 + 2] = b; bytes[i * 4 + 3] = 255;
  }
  return bytes;
}

function steppedRamp(colours) {
  if (!colours?.length) return solidRamp(NO_DATA_COLOR);
  const n = colours.length;
  const rgb = colours.map(hexToRgbBytes);
  const bytes = new Uint8Array(RAMP_WIDTH * 4);
  for (let i = 0; i < RAMP_WIDTH; i += 1) {
    const idx = Math.min(n - 1, Math.floor((i / RAMP_WIDTH) * n));
    const [r, g, b] = rgb[idx];
    bytes[i * 4] = r; bytes[i * 4 + 1] = g; bytes[i * 4 + 2] = b; bytes[i * 4 + 3] = 255;
  }
  return bytes;
}

function interpolatedRamp(colours) {
  if (!colours?.length) return solidRamp(NO_DATA_COLOR);
  const rgb = colours.map(hexToRgbBytes);
  const bytes = new Uint8Array(RAMP_WIDTH * 4);
  const segs = Math.max(1, rgb.length - 1);
  for (let i = 0; i < RAMP_WIDTH; i += 1) {
    const t = (i / (RAMP_WIDTH - 1)) * segs;
    const k = Math.min(segs - 1, Math.floor(t));
    const f = t - k;
    const a = rgb[k], b = rgb[Math.min(rgb.length - 1, k + 1)];
    bytes[i * 4] = Math.round(a[0] + (b[0] - a[0]) * f);
    bytes[i * 4 + 1] = Math.round(a[1] + (b[1] - a[1]) * f);
    bytes[i * 4 + 2] = Math.round(a[2] + (b[2] - a[2]) * f);
    bytes[i * 4 + 3] = 255;
  }
  return bytes;
}

function resamplePalette(palette, count) {
  if (palette.length === count) return palette.slice();
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0 : (i / (count - 1)) * (palette.length - 1);
    const k = Math.min(palette.length - 1, Math.round(t));
    out.push(palette[k]);
  }
  return out;
}

function fmt(v) {
  if (!Number.isFinite(v)) return 'n/a';
  if (Math.abs(v) >= 1000) return v.toFixed(0);
  if (Math.abs(v) >= 10) return v.toFixed(1);
  if (Math.abs(v) >= 0.1) return v.toFixed(2);
  return v.toFixed(3);
}

function linearLegend(min, max, binCount, binColours, continuous, palette) {
  if (continuous) {
    return palette.map((c, i) => ({ color: c, label: fmt(min + ((max - min) * i) / (palette.length - 1)), continuous: true }));
  }
  const step = (max - min) / binCount;
  return binColours.map((c, i) => ({ color: c, label: `${fmt(min + step * i)} – ${fmt(i === binCount - 1 ? max : min + step * (i + 1))}`, min: min + step * i, max: min + step * (i + 1) }));
}

function logLegend(floor, max, binCount, binColours, continuous, palette) {
  const lo = Math.log10(floor);
  const hi = Math.log10(Math.max(max, floor * 10));
  const at = (t) => Math.pow(10, lo + (hi - lo) * t);
  if (continuous) {
    return palette.map((c, i) => ({ color: c, label: fmt(at(i / (palette.length - 1))), continuous: true }));
  }
  return binColours.map((c, i) => ({ color: c, label: `${fmt(at(i / binCount))} – ${fmt(at((i + 1) / binCount))}`, min: at(i / binCount), max: at((i + 1) / binCount) }));
}
