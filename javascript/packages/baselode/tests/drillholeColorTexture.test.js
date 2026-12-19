/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { buildDrillholeTubeGeometry } from '../src/viz/drillholeTubeGeometry.js';
import {
  buildDrillholeColorLayer,
  buildHoleTextureData,
  hexToRgbBytes,
  intervalRunsForHole,
  MAX_DEPTH_TEXELS,
  holeTextureWidth,
  packIntervalLayer,
  packedTextureSize,
  RAMP_WIDTH,
  resolveColorMode,
  sampleLayerColorBytes,
  NO_DATA_COLOR,
  PRESENCE_COLOR,
} from '../src/viz/drillholeColorTexture.js';

const holes = [
  { id: 'DDH001', points: [{ x: 0, y: 0, z: 0, md: 0 }, { x: 0, y: 0, z: -100, md: 100 }] },
  { id: 'ddh002', points: [{ x: 10, y: 0, z: 0, md: 0 }, { x: 10, y: 0, z: -50, md: 50 }] },
];
const meta = () => buildDrillholeTubeGeometry(holes).holes;

describe('resolveColorMode', () => {
  it('maps render options to a colouring mode', () => {
    expect(resolveColorMode({})).toBe('none');
    expect(resolveColorMode({ selectedAssayVariable: '__HAS_ASSAY__', isCategoricalVariable: true })).toBe('presence');
    expect(resolveColorMode({ selectedAssayVariable: 'au', isCategoricalVariable: true })).toBe('categorical');
    expect(resolveColorMode({ selectedAssayVariable: 'au' })).toBe('numeric');
  });
});

describe('buildDrillholeColorLayer', () => {
  it('rasterises a 1 m interval so it survives a 100 m survey segment', () => {
    const layer = buildDrillholeColorLayer(meta(), {
      mode: 'numeric',
      scaleMode: 'linear',
      depthTexels: 200,
      intervalsByHole: { DDH001: [{ from: 40, to: 41, value: 10 }, { from: 0, to: 100, value: 0 }].reverse() },
    });
    // Later intervals paint over earlier ones: the 1 m hit lands on top.
    const row = layer.intervalData.subarray(0, 200);
    expect(row[80]).toBeCloseTo(1); // 40 m of 100 m → texel 80, value 10 = max → 1
    expect(row[79]).toBeCloseTo(0);
    expect(row[82]).toBeCloseTo(0);
    expect(layer.legend.entries.length).toBeGreaterThan(0);
  });

  it('leaves unpainted depth as no-data and matches holes case-insensitively', () => {
    const layer = buildDrillholeColorLayer(meta(), {
      mode: 'numeric',
      depthTexels: 100,
      intervalsByHole: { DDH002: [{ from: 0, to: 25, value: 3 }] },
    });
    const row0 = layer.intervalData.subarray(0, 100);
    const row1 = layer.intervalData.subarray(100, 200);
    expect(row0.every((v) => v === -1)).toBe(true);
    expect(row1[10]).toBeGreaterThanOrEqual(0);
    expect(row1[75]).toBe(-1);
    expect(sampleLayerColorBytes(layer, 0, 0.5)).toEqual(hexToRgbBytes(NO_DATA_COLOR));
  });

  it('assigns stable category indices and a matching legend', () => {
    const layer = buildDrillholeColorLayer(meta(), {
      mode: 'categorical',
      depthTexels: 100,
      intervalsByHole: {
        DDH001: [{ from: 0, to: 50, value: 'shale' }, { from: 50, to: 100, value: 'basalt' }],
        ddh002: [{ from: 0, to: 50, value: 'shale' }],
      },
      categoryColorMap: { basalt: '#112233' },
    });
    expect(layer.categories).toEqual(['basalt', 'shale']);
    expect(layer.legend.entries[0]).toMatchObject({ label: 'basalt', color: '#112233' });
    // basalt is index 0 → texel value 0.25, shale index 1 → 0.75
    expect(layer.intervalData[10]).toBeCloseTo(0.75);
    expect(layer.intervalData[90]).toBeCloseTo(0.25);
    expect(sampleLayerColorBytes(layer, 0, 0.9)).toEqual([0x11, 0x22, 0x33]);
    const runs = intervalRunsForHole(layer, 0);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({ start: 0, end: 0.5 });
  });

  it('presence mode paints one colour wherever any interval exists', () => {
    const layer = buildDrillholeColorLayer(meta(), {
      mode: 'presence',
      depthTexels: 20,
      intervalsByHole: { DDH001: [{ from: 20, to: 30 }] },
    });
    expect(Array.from(layer.intervalData.subarray(0, 20))).toEqual([-1, -1, -1, -1, 1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]);
    expect(sampleLayerColorBytes(layer, 0, 0.25)).toEqual(hexToRgbBytes(PRESENCE_COLOR));
    expect(layer.legend.entries.map((e) => e.label)).toEqual(['Has assay data', 'No assay data']);
  });

  it('quantile mode bins by rank so outliers do not flatten the ramp', () => {
    const values = [1, 1, 1, 1, 2, 2, 2, 2, 3, 1000];
    const intervals = values.map((v, i) => ({ from: i * 10, to: i * 10 + 10, value: v }));
    const layer = buildDrillholeColorLayer(meta(), { mode: 'numeric', scaleMode: 'quantile', bins: 5, depthTexels: 100, intervalsByHole: { DDH001: intervals } });
    // 5 bins, but every 2 lands in the 1–2 bin, so the 2–2 bin is not listed.
    expect(layer.legend.entries).toHaveLength(4);
    expect(layer.intervalData[5]).toBeLessThan(layer.intervalData[95]);
    expect(layer.intervalData[85]).toBeLessThan(layer.intervalData[95]);
  });

  it('quantile legend lists only bins a value lands in', () => {
    const values = [-2, -2, -2, -2, -2, -2, -2, 1, 5, 9];
    const intervals = values.map((v, i) => ({ from: i * 10, to: i * 10 + 10, value: v }));
    const layer = buildDrillholeColorLayer(meta(), { mode: 'numeric', scaleMode: 'quantile', bins: 10, depthTexels: 100, intervalsByHole: { DDH001: intervals } });
    const { entries } = layer.legend;
    expect(entries.length).toBeLessThan(10);
    expect(entries.filter((e) => e.label === '-2.00 – -2.00')).toHaveLength(1);
    expect(new Set(entries.map((e) => e.label)).size).toBe(entries.length);
    expect(new Set(entries.map((e) => e.color)).size).toBe(entries.length);
    // Every listed bin holds a value, and every value's bin is listed.
    values.forEach((v) => {
      expect(entries.some((e) => v >= e.min && v <= e.max)).toBe(true);
    });
  });

  it('quantile legend labels stay distinct for closely spaced values', () => {
    const values = Array.from({ length: 11 }, (_, i) => 0.1 + i * 0.001);
    const intervals = values.map((v, i) => ({ from: i * 5, to: i * 5 + 5, value: v }));
    const layer = buildDrillholeColorLayer(meta(), { mode: 'numeric', scaleMode: 'quantile', depthTexels: 100, intervalsByHole: { DDH001: intervals } });
    const labels = layer.legend.entries.map((e) => e.label);
    expect(labels.length).toBeGreaterThan(5);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels[0]).toBe('0.100 – 0.101');
  });

  it('quantile legend labels stay distinct across a rounding boundary', () => {
    const intervals = [0.6245, 0.6255].map((v, i) => ({ from: i * 5, to: i * 5 + 5, value: v }));
    const layer = buildDrillholeColorLayer(meta(), { mode: 'numeric', scaleMode: 'quantile', depthTexels: 100, intervalsByHole: { DDH001: intervals } });
    const labels = layer.legend.entries.map((e) => e.label);
    expect(labels.length).toBe(2);
    expect(new Set(labels).size).toBe(2);
  });

  it('quantile legend for a constant value has one entry', () => {
    const intervals = [0, 1, 2].map((i) => ({ from: i * 10, to: i * 10 + 10, value: 4 }));
    const layer = buildDrillholeColorLayer(meta(), { mode: 'numeric', scaleMode: 'quantile', depthTexels: 32, intervalsByHole: { DDH001: intervals } });
    expect(layer.legend.entries).toHaveLength(1);
  });

  it('log mode handles zero and negative values by clamping to the positive floor', () => {
    const layer = buildDrillholeColorLayer(meta(), {
      mode: 'numeric', scaleMode: 'log', depthTexels: 16,
      intervalsByHole: { DDH001: [{ from: 0, to: 50, value: 0 }, { from: 50, to: 100, value: 100 }] },
    });
    expect(layer.intervalData[0]).toBeCloseTo(0);
    expect(layer.intervalData[15]).toBeCloseTo(1);
  });
});

describe('buildDrillholeColorLayer edge cases', () => {
  it('treats null and blank numeric values as no data, not zero', () => {
    const layer = buildDrillholeColorLayer(meta(), {
      mode: 'numeric', scaleMode: 'linear', depthTexels: 16,
      intervalsByHole: { DDH001: [
        { from: 0, to: 25, value: null }, { from: 25, to: 50, value: ' ' },
        { from: 50, to: 75, value: 5 }, { from: 75, to: 100, value: 10 },
      ] },
    });
    expect(layer.intervalData[0]).toBe(-1);
    expect(layer.intervalData[5]).toBe(-1);
    expect(layer.intervalData[8]).toBeCloseTo(0);
    expect(layer.intervalData[15]).toBeCloseTo(1);
  });

  it('falls back to a linear scale when a log scale has no positive values', () => {
    const layer = buildDrillholeColorLayer(meta(), {
      mode: 'numeric', scaleMode: 'log', depthTexels: 16,
      intervalsByHole: { DDH001: [{ from: 0, to: 50, value: -2 }, { from: 50, to: 100, value: 0 }] },
    });
    expect(layer.legend.scaleMode).toBe('linear');
    expect(layer.intervalData[0]).toBeCloseTo(0);
    expect(layer.intervalData[15]).toBeCloseTo(1);
    expect(layer.legend.entries.every((e) => !/n\/a/.test(e.label))).toBe(true);
  });

  it('survives a categorical attribute with no categories at all', () => {
    const layer = buildDrillholeColorLayer(meta(), { mode: 'categorical', depthTexels: 16, intervalsByHole: { DDH001: [{ from: 0, to: 10, value: '' }] } });
    expect(layer.categories).toEqual([]);
    expect(layer.rampBytes).toHaveLength(256 * 4);
    expect(layer.intervalData.every((v) => v === -1)).toBe(true);
  });
});

describe('buildHoleTextureData', () => {
  it('stores a base colour and a visibility flag per hole', () => {
    const data = buildHoleTextureData(meta(), { visibleIds: new Set(['ddh001']) });
    expect(data).toHaveLength(8);
    expect(data[3]).toBe(1);
    expect(data[7]).toBe(0);
    expect(data[0]).toBeGreaterThan(0);
  });
});

// The shader's lookup (drillholeMaterial.js) on the packed textures.
// floor(a / b) as the shader's baselodeWholeDiv computes it on a GPU whose
// division is a 32-bit reciprocal multiplication (the least exact case).
function wholeDiv(a, b) {
  const f = Math.fround;
  let q = Math.floor(f(f(a + 0.5) * f(1 / b)));
  const r = f(a - f(q * b));
  if (r < 0) q -= 1;
  else if (r >= b) q += 1;
  return q;
}

// The packed lookup as the shader does it, in 32-bit floats.
function packedValue(packed, hole, md) {
  const f = Math.fround;
  const [column, row, count, stride] = packed.layout.subarray(hole * 4, hole * 4 + 4);
  if (count < 0.5) return -1;
  const full = f(count * stride);
  const fullTexel = Math.min(full - 1, Math.max(0, Math.floor(f(f(md) * full))));
  const at = column + Math.min(count - 1, wholeDiv(fullTexel, stride));
  const wraps = wholeDiv(at, packed.width);
  const raw = packed.data[(row + wraps) * packed.width + (at - wraps * packed.width)];
  return packed.halfFloat ? THREE.DataUtils.fromHalfFloat(raw) : raw;
}
const rampTexel = (t) => Math.min(RAMP_WIDTH - 1, Math.max(0, Math.floor(t * RAMP_WIDTH)));

// Texel x of a hole's row reduced to `width`: the first texel with data
// among the source texels it spans, else no data.
function downsampledTexel(layer, hole, x, width) {
  const start = Math.floor((x * layer.width) / width);
  const end = Math.min(layer.width, Math.ceil(((x + 1) * layer.width) / width));
  for (let i = start; i < end; i += 1) {
    const v = layer.intervalData[hole * layer.width + i];
    if (v >= 0) return v;
  }
  return layer.intervalData[hole * layer.width + start];
}

// Hole metadata as buildDrillholeTubeGeometry reports it, without geometry.
function manyHoles(count, length = 100) {
  return Array.from({ length: count }, (_, index) => ({ id: `H${index}`, index, mdMin: 0, length }));
}

describe('packIntervalLayer', () => {
  const mixed = () => {
    const holesMeta = manyHoles(6);
    const intervalsByHole = {
      H0: [{ from: 0, to: 100, value: 'a' }], // one value: one texel
      H1: [], // no data: no texels
      H2: [{ from: 0, to: 50, value: 'a' }, { from: 50, to: 100, value: 'b' }], // halves
      H3: [{ from: 12.3, to: 47.9, value: 'c' }], // arbitrary edges: full width
      H4: [{ from: 25, to: 75, value: 'b' }], // quarters
      H5: [{ from: 0, to: 0.05, value: 'a' }], // under one texel
    };
    return buildDrillholeColorLayer(holesMeta, { mode: 'categorical', intervalsByHole });
  };

  it('stores each row at the coarsest exact stride, and no texels for holes without data', () => {
    const packed = packIntervalLayer(mixed());
    expect(Array.from(packed.texels)).toEqual([1, 0, 2, 1024, 4, 1024]);
    expect(packed.lossy).toBe(false);
  });

  it('gives the same value as the full row at every depth', () => {
    const layer = mixed();
    const packed = packIntervalLayer(layer, { maxTextureSize: 1000 }); // rows wrap
    expect(packed.width).toBeLessThanOrEqual(1000);
    expect(packed.height).toBeGreaterThan(1);
    for (let hole = 0; hole < 6; hole += 1) {
      for (let k = 0; k <= 4096; k += 1) {
        const md = k / 4096;
        const full = layer.intervalData[hole * layer.width + Math.min(layer.width - 1, Math.floor(md * layer.width))];
        const value = packedValue(packed, hole, md);
        expect(value < 0).toBe(full < 0);
        if (full >= 0) expect(rampTexel(value)).toBe(rampTexel(full));
      }
    }
  });

  it('uses half floats only when every value keeps its ramp colour', () => {
    expect(packIntervalLayer(mixed()).halfFloat).toBe(true);
    const holesMeta = manyHoles(2);
    const intervalsByHole = { H0: [{ from: 0, to: 50, value: 1 }, { from: 50, to: 100, value: 2 }], H1: [{ from: 0, to: 100, value: 1.0000001 }] };
    // Stepped linear bins: values at bin edges, where rounding could cross one.
    const stepped = buildDrillholeColorLayer(holesMeta, { mode: 'numeric', scaleMode: 'linear', intervalsByHole: {
      H0: Array.from({ length: 100 }, (_, i) => ({ from: i, to: i + 1, value: i * 0.7919 })),
      H1: [{ from: 0, to: 100, value: 3 }],
    } });
    const packedStepped = packIntervalLayer(stepped);
    const values = new Set(stepped.intervalData);
    const crosses = [...values].some((v) => v >= 0 && rampTexel(v) !== rampTexel(THREE.DataUtils.fromHalfFloat(THREE.DataUtils.toHalfFloat(v))));
    expect(packedStepped.halfFloat).toBe(!crosses);
    // A continuous ramp is linearly filtered: any rounding can show.
    const continuous = buildDrillholeColorLayer(holesMeta, { mode: 'numeric', scaleMode: 'linear', continuous: true, intervalsByHole });
    expect(packIntervalLayer(continuous).halfFloat).toBe(false);
  });

  it('packs more holes than a GPU texture is tall', () => {
    const count = 20000;
    const holesMeta = manyHoles(count);
    const intervalsByHole = {};
    for (let i = 0; i < count; i += 1) {
      intervalsByHole[`H${i}`] = [{ from: (i % 97) + 0.37, to: (i % 97) + 2.91, value: (i % 3) ? 'x' : 'y' }];
    }
    const layer = buildDrillholeColorLayer(holesMeta, { mode: 'categorical', intervalsByHole });
    const packed = packIntervalLayer(layer, { maxTextureSize: 16384 });
    expect(packed.height).toBeLessThanOrEqual(16384);
    expect(packed.layoutWidth * packed.layoutHeight).toBeGreaterThanOrEqual(count);
    expect(packed.layoutHeight).toBeLessThanOrEqual(16384);
    for (const hole of [0, 1, 4095, 4096, 12345, count - 1]) {
      for (const md of [0, 0.004, 0.0137, 0.02, 0.5, 0.999]) {
        const full = layer.intervalData[hole * layer.width + Math.min(layer.width - 1, Math.floor(md * layer.width))];
        const value = packedValue(packed, hole, md);
        expect(value < 0).toBe(full < 0);
        if (full >= 0) expect(rampTexel(value)).toBe(rampTexel(full));
      }
    }
  });

  it('downsamples the layer, and says so, only when the rows cannot fit', () => {
    const layer = mixed();
    expect(packIntervalLayer(layer).layer).toBe(layer);
    const packed = packIntervalLayer(layer, { maxTextureSize: 32 });
    expect(packed.lossy).toBe(true);
    expect(packed.height).toBeLessThanOrEqual(32);
    expect(packed.width).toBeLessThanOrEqual(32);
    expect(packed.layer.downsampledFrom).toBe(1024);
    expect(packed.layer.width).toBeLessThan(1024);
    expect(packed.layer.legend).toBe(layer.legend);
  });

  // The packed texels must equal the returned layer, which the line level of
  // detail draws, at every depth; and a downsample must read whole indices.
  const expectPackedMatchesLayer = (packed) => {
    const { layer } = packed;
    const mismatches = [];
    for (let hole = 0; hole < layer.height && mismatches.length < 5; hole += 1) {
      for (let k = 0; k <= 2048; k += 1) {
        const md = k / 2048;
        const expected = layer.intervalData[hole * layer.width + Math.min(layer.width - 1, Math.floor(md * layer.width))];
        const value = packed.rectangular ? expected : packedValue(packed, hole, md);
        const same = !Number.isNaN(expected) && (value < 0) === (expected < 0)
          && (expected < 0 || rampTexel(value) === rampTexel(expected));
        if (!same) mismatches.push({ hole, md, expected, value });
      }
    }
    expect(mismatches).toEqual([]);
  };

  it('downsamples a row width that is not a power of two with whole source indices', () => {
    const holesMeta = manyHoles(3);
    const layer = buildDrillholeColorLayer(holesMeta, {
      mode: 'categorical',
      depthTexels: 17,
      intervalsByHole: {
        H0: Array.from({ length: 17 }, (_, i) => ({ from: (i * 100) / 17, to: ((i + 1) * 100) / 17, value: `c${i % 5}` })),
        H1: [{ from: 10, to: 90, value: 'c1' }],
        H2: [{ from: 0, to: 100, value: 'c2' }],
      },
    });
    expect(layer.width).toBe(17);
    const packed = packIntervalLayer(layer, { maxTextureSize: 4 });
    expect(packed.lossy).toBe(true);
    expect(packed.height).toBeLessThanOrEqual(4);
    const values = packed.halfFloat ? Array.from(packed.data, THREE.DataUtils.fromHalfFloat) : Array.from(packed.data);
    expect(values.some(Number.isNaN)).toBe(false);
    expectPackedMatchesLayer(packed);
  });

  it('matches its returned layer when lossless and when downsampled', () => {
    expectPackedMatchesLayer(packIntervalLayer(mixed(), { maxTextureSize: 1000 }));
    expectPackedMatchesLayer(packIntervalLayer(mixed(), { maxTextureSize: 32 }));
  });

  it('stores a row of one value in one texel at any width', () => {
    // 2,050 holes 2,047 texels deep on a 2,048 GPU: constant rows take one
    // texel each, so the short interval in the last hole survives.
    const holesMeta = manyHoles(2050);
    const intervalsByHole = Object.fromEntries(holesMeta.map((h) => [h.id, [{ from: 0, to: 100, value: 'a' }]]));
    intervalsByHole.H2049 = [{ from: 0, to: 99.9, value: 'a' }, { from: 99.9, to: 100, value: 'b' }];
    const layer = buildDrillholeColorLayer(holesMeta, { mode: 'categorical', depthTexels: 2047, intervalsByHole });
    const packed = packIntervalLayer(layer, { maxTextureSize: 2048 });
    expect(packed.lossy).toBe(false);
    expect(packed.texels[0]).toBe(1);
    expect(packed.texels[2049]).toBe(2047);
    expect(packedValue(packed, 2049, 0.9999)).toBe(layer.intervalData[2049 * 2047 + 2046]);
    expect(packedValue(packed, 2049, 0.9999)).not.toBe(packedValue(packed, 2049, 0.5));
    expectPackedMatchesLayer(packIntervalLayer(buildDrillholeColorLayer(manyHoles(3), {
      mode: 'categorical',
      depthTexels: 17,
      intervalsByHole: { H0: [{ from: 0, to: 100, value: 'a' }], H2: [{ from: 0, to: 40, value: 'b' }] },
    })));
  });

  it('uses strides that are not powers of two before downsampling', () => {
    // 4,200 holes 4,095 texels deep on a 4,096 GPU: rows changing at texel
    // 1,365 need three texels each, so nothing has to be downsampled and the
    // one-texel interval at the end of the last hole survives.
    const holesMeta = manyHoles(4200);
    const intervalsByHole = Object.fromEntries(holesMeta.map((h) => [h.id, [
      { from: 0, to: 100 / 3, value: 'a' },
      { from: 100 / 3, to: 100, value: 'b' },
    ]]));
    intervalsByHole.H4199 = [{ from: 0, to: 99.99, value: 'a' }, { from: 99.99, to: 100, value: 'c' }];
    const layer = buildDrillholeColorLayer(holesMeta, { mode: 'categorical', depthTexels: 4095, intervalsByHole });
    const row = Array.from(layer.intervalData.subarray(0, 4095));
    const firstChange = row.findIndex((v, i) => i > 0 && v !== row[i - 1]);
    expect(4095 % firstChange).toBe(0);
    const packed = packIntervalLayer(layer, { maxTextureSize: 4096 });
    expect(packed.lossy).toBe(false);
    expect(packed.texels[0]).toBe(4095 / firstChange);
    expect(rampTexel(packedValue(packed, 4199, 0.99999))).toBe(rampTexel(layer.intervalData[4199 * 4095 + 4094]));
    expect(rampTexel(packedValue(packed, 4199, 0.99999))).not.toBe(rampTexel(packedValue(packed, 4199, 0.5)));
  });

  it('keeps rows as they are, sharing the layer buffer, when packing saves nothing', () => {
    // Each row changes at an odd texel, so every row needs its full width.
    const fullRows = (count, depthTexels = 1024, constant = []) => {
      const holesMeta = manyHoles(count);
      const intervalsByHole = Object.fromEntries(holesMeta.map((h, i) => [h.id, constant.includes(i)
        ? [{ from: 0, to: 100, value: 5 }]
        : [{ from: (((2 * i + 1) % depthTexels) * 100) / depthTexels + 0.01, to: 99, value: i + 1 }]]));
      return buildDrillholeColorLayer(holesMeta, { mode: 'numeric', scaleMode: 'linear', continuous: true, depthTexels, intervalsByHole });
    };
    const four = fullRows(4);
    const rows = packIntervalLayer(four, { maxTextureSize: 1024 });
    expect(rows.rectangular).toBe(true);
    expect(rows.layout).toBe(null);
    expect([rows.width, rows.height]).toEqual([1024, 4]);
    expect(rows.data).toBe(four.intervalData);
    // Rows wider than the GPU allows cannot stay as they are.
    const wrapped = packIntervalLayer(four, { maxTextureSize: 1000 });
    expect(wrapped.rectangular).toBe(false);
    expectPackedMatchesLayer(wrapped);
    // All but one row full: packing saves 63 texels (252 bytes) but needs a
    // 512-entry layout texture (8 KiB), more bytes than the rows.
    const nearlyFull = fullRows(512, 64, [7]);
    expect(Array.from(packIntervalLayer(nearlyFull, { maxTextureSize: 256 }).texels).filter((t) => t !== 64)).toEqual([1]);
    const kept = packIntervalLayer(nearlyFull, { maxTextureSize: 16384 });
    expect(kept.rectangular).toBe(true);
    expect(kept.data).toBe(nearlyFull.intervalData);
    // A continuous ramp cannot use half floats, so the rows are kept without
    // first building (and discarding) a packed copy.
    // Seven full rows of 1024 on a 3000 limit would pack as 2390 x 3, with
    // padding, so packing would copy the rows.
    const seven = fullRows(7);
    const lengths = [];
    vi.stubGlobal('Float32Array', class extends Float32Array {
      constructor(...args) { super(...args); lengths.push(this.length); }
    });
    try {
      expect(packIntervalLayer(seven, { maxTextureSize: 3000 }).rectangular).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(lengths.filter((length) => length >= 1000)).toEqual([]);
  });

  it('shares the layer buffer when full rows wrap past the GPU row limit', () => {
    // 200 full rows of 64 texels with a 128-texel limit: 128 x 100, the
    // source buffer in order.
    const holesMeta = manyHoles(200);
    const intervalsByHole = Object.fromEntries(holesMeta.map((h, i) => [h.id, [{ from: (((2 * i + 1) % 64) * 100) / 64 + 0.01, to: 99, value: i + 1 }]]));
    const layer = buildDrillholeColorLayer(holesMeta, { mode: 'numeric', scaleMode: 'linear', continuous: true, depthTexels: 64, intervalsByHole });
    const packed = packIntervalLayer(layer, { maxTextureSize: 128 });
    expect(packed.rectangular).toBe(false);
    expect(Array.from(packed.texels).every((t) => t === 64)).toBe(true);
    expect([packed.width, packed.height]).toEqual([128, 100]);
    expect(packed.data).toBe(layer.intervalData);
    expectPackedMatchesLayer(packed);
  });

  it('picks the full row\'s texel at interval boundaries in 32-bit floats', () => {
    // 1200 texels with a boundary at 84%: the row packs to 25 texels (stride
    // 48), and floor(md * 25) would round differently from floor(md * 1200).
    const f = Math.fround;
    const bits = new Float32Array(1);
    const words = new Uint32Array(bits.buffer);
    const step = (x, by) => { bits[0] = x; words[0] += by; return bits[0]; };
    const holesMeta = manyHoles(3);
    const layer = buildDrillholeColorLayer(holesMeta, {
      mode: 'categorical',
      depthTexels: 1200,
      intervalsByHole: {
        H0: [{ from: 0, to: 84, value: 'a' }, { from: 84, to: 100, value: 'b' }],
        H1: [{ from: 0, to: 37.5, value: 'a' }, { from: 37.5, to: 62.5, value: 'b' }, { from: 62.5, to: 100, value: 'c' }],
        H2: [{ from: 0, to: 30, value: 'c' }, { from: 30, to: 100, value: 'a' }],
      },
    });
    const packed = packIntervalLayer(layer);
    expect(packed.texels[0]).toBe(25);
    const mismatches = [];
    for (let hole = 0; hole < 3; hole += 1) {
      for (let k = 1; k < 1200; k += 1) {
        const boundary = f(k / 1200);
        for (let by = -4; by <= 4; by += 1) {
          const md = step(boundary, by);
          const expected = layer.intervalData[hole * 1200 + Math.min(1199, Math.floor(f(md * 1200)))];
          const value = packedValue(packed, hole, md);
          if (rampTexel(value) !== rampTexel(expected)) mismatches.push({ hole, md, expected, value });
        }
      }
    }
    expect(mismatches.slice(0, 5)).toEqual([]);
    expect(rampTexel(packedValue(packed, 0, f(0.84)))).toBe(rampTexel(layer.intervalData[Math.floor(f(f(0.84) * 1200))]));
  });

  it('divides whole texel numbers exactly with a reciprocal-multiplying GPU', () => {
    // Without the remainder correction, 4,209,659 / 16,380 rounds to 257.
    const f = Math.fround;
    expect(Math.floor(f(f(4209659 + 0.5) * f(1 / 16380)))).toBe(257);
    expect(wholeDiv(4209659, 16380)).toBe(256);
    for (const b of [1, 3, 48, 1000, 16380, 16384]) {
      for (let a = Math.max(0, 4194304 + 16384 - 5 * b); a < 4194304 + 16384; a += 1 + (a % 7)) {
        if (wholeDiv(a, b) !== Math.floor(a / b)) throw new Error(`${a} / ${b}`);
      }
    }
  });

  it('caps the depth resolution where the GPU lookup stays exact', () => {
    const f = Math.fround;
    let warnings = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { warnings += 1; });
    let layer;
    try {
      // A one-texel presence interval near the end of a 2^24-texel request.
      layer = buildDrillholeColorLayer(manyHoles(1), {
        mode: 'presence',
        depthTexels: 16777216,
        intervalsByHole: { H0: [{ from: (12582911 / 16777216) * 100, to: (12582912 / 16777216) * 100, value: 1 }] },
      });
    } finally {
      warn.mockRestore();
    }
    expect(layer.width).toBe(MAX_DEPTH_TEXELS);
    expect(warnings).toBe(1);
    const packed = packIntervalLayer(layer, { maxTextureSize: 16384 });
    expect(packed.lossy).toBe(false);
    // Every texel of the interval reads back in 32-bit float addressing.
    const covered = [];
    layer.intervalData.forEach((v, x) => { if (v >= 0) covered.push(x); });
    expect(covered.length).toBeGreaterThan(0);
    for (const x of covered) {
      const md = f((x + 0.5) / layer.width);
      expect(packedValue(packed, 0, md)).toBe(layer.intervalData[Math.floor(f(md * layer.width))]);
    }
  });

  it('keeps every interval when downsampling, as painting at that width does', () => {
    // A 0.1 m assay at the bottom of each 100 m hole: at 64 texels it still
    // covers the last texel, as a layer built at 64 texels paints it.
    const holesMeta = manyHoles(64);
    const intervalsByHole = Object.fromEntries(holesMeta.map((h) => [h.id, [{ from: 99.9, to: 100, value: 1 }]]));
    const layer = buildDrillholeColorLayer(holesMeta, { mode: 'presence', intervalsByHole });
    const packed = packIntervalLayer(layer, { maxTextureSize: 64 });
    expect(packed.lossy).toBe(true);
    expect(packed.layer.width).toBe(64);
    const direct = buildDrillholeColorLayer(holesMeta, { mode: 'presence', depthTexels: 64, intervalsByHole });
    const hasData = (v) => v >= 0;
    expect(Array.from(packed.layer.intervalData, hasData)).toEqual(Array.from(direct.intervalData, hasData));
    expectPackedMatchesLayer(packed);
  });

  it('paints adjacent intervals exactly when downsampling with a rebuild', () => {
    // A then a 0.05 m B at the bottom of each hole: painting at the coarser
    // width keeps B, as building the layer at that width does.
    const holesMeta = manyHoles(64);
    const options = {
      mode: 'categorical',
      intervalsByHole: Object.fromEntries(holesMeta.map((h) => [h.id, [
        { from: 0, to: 99.95, value: 'A' },
        { from: 99.95, to: 100, value: 'B' },
      ]])),
    };
    const layer = buildDrillholeColorLayer(holesMeta, options);
    const rebuild = (depthTexels) => buildDrillholeColorLayer(holesMeta, { ...options, depthTexels });
    const packed = packIntervalLayer(layer, { maxTextureSize: 64, rebuild });
    expect(packed.lossy).toBe(true);
    const direct = rebuild(packed.layer.width);
    expect(Array.from(packed.layer.intervalData)).toEqual(Array.from(direct.intervalData));
    expect(packed.layer.downsampledFrom).toBe(1024);
    expect(new Set(direct.intervalData).size).toBe(2); // both categories kept
    expectPackedMatchesLayer(packed);
  });

  it('repaints below 16 texels per hole when the GPU needs it', () => {
    // 2048 holes on a 64-texel GPU (4096 texels) leave 2 texels per hole.
    const holesMeta = manyHoles(2048);
    const options = {
      mode: 'categorical',
      intervalsByHole: Object.fromEntries(holesMeta.map((h, i) => [h.id, [
        { from: 0, to: 99.95, value: 'A' },
        { from: 99.95, to: 100, value: i % 2 ? 'B' : 'C' },
      ]])),
    };
    const layer = buildDrillholeColorLayer(holesMeta, options);
    const rebuild = (depthTexels) => buildDrillholeColorLayer(holesMeta, { ...options, depthTexels, exactDepthTexels: true });
    const packed = packIntervalLayer(layer, { maxTextureSize: 64, rebuild });
    expect(packed.layer.width).toBeLessThan(16);
    expect(Array.from(packed.layer.intervalData)).toEqual(Array.from(rebuild(packed.layer.width).intervalData));
    expect(new Set(packed.layer.intervalData).size).toBe(3); // A, B and C all kept
    expect(buildDrillholeColorLayer(holesMeta, { ...options, depthTexels: 4 }).width).toBe(16); // public minimum
  });

  it('samples every downsampled resolution from the original layer', () => {
    // 1025 texels deep, reduced twice (1025 -> 513 -> 257): texel x of the
    // result spans original texels floor(x * 1025 / 257) onwards.
    const holesMeta = manyHoles(200);
    const intervalsByHole = Object.fromEntries(holesMeta.map((h, i) => [h.id, Array.from({ length: 30 }, (_, k) => ({
      from: k * 3.3 + (i % 5) * 0.01, to: k * 3.3 + 1.7, value: `c${(k + i) % 4}`,
    }))]));
    const layer = buildDrillholeColorLayer(holesMeta, { mode: 'categorical', depthTexels: 1025, intervalsByHole });
    const packed = packIntervalLayer(layer, { maxTextureSize: 256 });
    expect(packed.lossy).toBe(true);
    const width = packed.layer.width;
    expect(width).toBe(257);
    for (let h = 0; h < 200; h += 37) {
      for (let x = 0; x < width; x += 1) {
        expect(packed.layer.intervalData[h * width + x]).toBe(downsampledTexel(layer, h, x, width));
      }
    }
    expectPackedMatchesLayer(packed);
  });

  it('never packs into more texels than the rows as they are', () => {
    // 16 full-width continuous rows and one constant row on a 16,384 GPU.
    const holesMeta = manyHoles(17);
    const intervalsByHole = Object.fromEntries(holesMeta.map((h, i) => [h.id, i === 16
      ? [{ from: 0, to: 100, value: 5 }]
      : [{ from: ((2 * i + 1) * 100) / 1024 + 0.01, to: 50, value: i + 1 }]]));
    const layer = buildDrillholeColorLayer(holesMeta, { mode: 'numeric', scaleMode: 'linear', continuous: true, intervalsByHole });
    const packed = packIntervalLayer(layer, { maxTextureSize: 16384 });
    // 8193 x 2: one partial row of padding, not 16384 x 2
    expect([packed.width, packed.height]).toEqual([8193, 2]);
    expect(packed.width * packed.height).toBeLessThanOrEqual(1024 * 17);
    expectPackedMatchesLayer(packed);
    // When packing does save space, the width is trimmed to the rows needed.
    const compact = packIntervalLayer(mixed(), { maxTextureSize: 1000 });
    expect(compact.width * compact.height - compact.texels.reduce((a, b) => a + b, 0)).toBeLessThan(compact.height);
  });

  it('keeps the per-hole layout within the GPU texture limit', () => {
    const holesMeta = manyHoles(3000);
    const intervalsByHole = Object.fromEntries(holesMeta.map((h) => [h.id, [{ from: 0, to: 50, value: 'a' }]]));
    const layer = buildDrillholeColorLayer(holesMeta, { mode: 'categorical', intervalsByHole });
    const packed = packIntervalLayer(layer, { maxTextureSize: 2048 });
    expect(packed.layoutWidth).toBe(2048);
    expect(packed.layoutHeight).toBe(2);
    expect(holeTextureWidth(2048)).toBe(2048);
    expect(buildHoleTextureData(holesMeta, { width: holeTextureWidth(2048) })).toHaveLength(2048 * 2 * 4);
    expect(holeTextureWidth(16384)).toBe(4096);
    expect(holeTextureWidth(undefined)).toBe(4096);
  });

  it('returns nothing for a layer without interval data', () => {
    expect(packIntervalLayer(buildDrillholeColorLayer(manyHoles(3), { mode: 'none' }))).toBeNull();
  });
});

describe('packedTextureSize', () => {
  it('wraps rows at the packed width', () => {
    expect(packedTextureSize(3)).toEqual({ width: 3, height: 1 });
    expect(packedTextureSize(0)).toEqual({ width: 1, height: 1 });
    expect(packedTextureSize(20000)).toEqual({ width: 4096, height: 5 });
  });

  it('lays hole data out as texels of that packing', () => {
    const data = buildHoleTextureData(manyHoles(5000), {});
    expect(data).toHaveLength(4096 * 2 * 4);
  });
});
