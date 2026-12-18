/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it } from 'vitest';
import {
  BASELODE_TOOL_UI_KINDS,
  BASELODE_TOOL_UI_SIZE_LIMITS,
  getBaselodeToolDefinitions,
  getBaselodeToolUiJsonSchema,
  mergeBaselodeStripLogPoints,
  sampleBaselodeToolUiIndexes,
  sampleBaselodeToolUiRows,
} from '../src/tool-ui/contracts-entry.js';

describe('Tool UI size limits', () => {
  it('covers every widget and is frozen', () => {
    expect(Object.keys(BASELODE_TOOL_UI_SIZE_LIMITS)).toEqual(Object.values(BASELODE_TOOL_UI_KINDS));
    expect(Object.isFrozen(BASELODE_TOOL_UI_SIZE_LIMITS)).toBe(true);
    expect(Object.isFrozen(BASELODE_TOOL_UI_SIZE_LIMITS['3d-scene'])).toBe(true);
  });

  it('puts the limits in the model-facing descriptions', () => {
    const rows = getBaselodeToolUiJsonSchema('box-plot').properties.rows.description;
    expect(rows).toContain('at most 2,000 rows');
    const scene = getBaselodeToolUiJsonSchema('3d-scene').properties;
    expect(scene.drillholes.properties.holes.description).toContain('at most 200 holes and 20,000 trace points');
    expect(scene.blocks.properties.data.description).toContain('at most 20,000 blocks');
    const raster = getBaselodeToolDefinitions({ kinds: ['geophysics-raster'] })[0];
    expect(raster.description).toContain('40,000 cells per band');
  });
});

describe('sampleBaselodeToolUiRows', () => {
  it('keeps every row when under the limit', () => {
    const rows = [{ a: 1 }, { a: 2 }];
    expect(sampleBaselodeToolUiRows(rows, 5)).toEqual(rows);
    expect(sampleBaselodeToolUiRows(rows, 5)).not.toBe(rows);
  });

  it('picks exactly maxRows rows in order, the same for the same seed', () => {
    const rows = Array.from({ length: 10000 }, (_, index) => ({ index }));
    const sample = sampleBaselodeToolUiRows(rows, 2000, { seed: 7 });
    expect(sample).toHaveLength(2000);
    const indexes = sample.map((row) => row.index);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    expect(new Set(indexes).size).toBe(2000);
    expect(sampleBaselodeToolUiRows(rows, 2000, { seed: 7 })).toEqual(sample);
    expect(sampleBaselodeToolUiRows(rows, 2000, { seed: 8 })).not.toEqual(sample);
    // Spread over the whole table, not bunched at the start.
    expect(indexes.filter((index) => index >= 8000).length).toBeGreaterThan(300);
  });

  it('rejects bad sizes', () => {
    expect(() => sampleBaselodeToolUiIndexes(10, 0)).toThrow(TypeError);
    expect(() => sampleBaselodeToolUiIndexes(10, 1.5)).toThrow(TypeError);
    expect(() => sampleBaselodeToolUiIndexes(10, 2, { seed: 0.5 })).toThrow(TypeError);
    expect(() => sampleBaselodeToolUiIndexes(10, 2, { seed: 2 ** 53 })).toThrow(TypeError);
    expect(() => sampleBaselodeToolUiRows('rows', 2)).toThrow(TypeError);
  });
});

describe('mergeBaselodeStripLogPoints', () => {
  it('weights numbers by interval length and picks the longest category', () => {
    const points = [
      { from: 0, to: 1, cu: 10, lith: 'BIF', hole_id: 'H1' },
      { from: 1, to: 4, cu: 2, lith: 'SHL', hole_id: 'H1' },
      { from: 4, to: 5, cu: null, lith: 'BIF', hole_id: 'H1' },
      { from: 5, to: 6, cu: 1, lith: 'SHL', hole_id: 'H1' },
    ];
    expect(mergeBaselodeStripLogPoints(points, 1)).toEqual([
      { from: 0, to: 6, cu: (10 + 2 * 3 + 1) / 5, lith: 'SHL', hole_id: 'H1' },
    ]);
  });

  it('sorts by depth and merges runs of equal size', () => {
    const points = Array.from({ length: 9 }, (_, index) => ({ depth: 8 - index, gamma: 8 - index }));
    const merged = mergeBaselodeStripLogPoints(points, 3);
    expect(merged).toEqual([
      { depth: 1, gamma: 1 },
      { depth: 4, gamma: 4 },
      { depth: 7, gamma: 7 },
    ]);
  });

  it('keeps categorical codes whole, skips missing categories and keeps nested values', () => {
    const points = [
      { from: 0, to: 1, rock: 1, lith: 'BIF', tags: ['a'] },
      { from: 1, to: 3, rock: 2, lith: 'nan', tags: { b: 1 } },
      { from: 3, to: 3.5, rock: 1, lith: ' NULL ' },
    ];
    expect(mergeBaselodeStripLogPoints(points, 1, { categorical: ['rock'] })).toEqual([
      { from: 0, to: 3.5, rock: 2, lith: 'BIF', tags: ['a'] },
    ]);
    expect(mergeBaselodeStripLogPoints(points, 1)[0].rock).toBeCloseTo(5.5 / 3.5);
    expect(() => mergeBaselodeStripLogPoints(points, 1, { categorical: 'rock' })).toThrow(TypeError);
  });

  it('never spans unsampled gaps and drops rows it cannot place', () => {
    const points = [
      { from: 0, to: 1, au: 1 },
      { from: 1, to: 2, au: 3 },
      { from: 100, to: 101, au: 5 },
      { au: 99 },
    ];
    expect(mergeBaselodeStripLogPoints(points, 2)).toEqual([
      { from: 0, to: 2, au: 2 },
      { from: 100, to: 101, au: 5 },
    ]);
    expect(() => mergeBaselodeStripLogPoints(points, 1)).toThrow(RangeError);
  });

  it('keeps depth samples apart from intervals so they never bridge a gap', () => {
    const points = [
      { from: 0, to: 1, au: 1 },
      { depth: 100, au: 9 },
      { from: 100, to: 101, au: 5 },
      { from: 50, to: 50, au: 3 },
    ];
    expect(mergeBaselodeStripLogPoints(points, 3)).toEqual([
      { from: 0, to: 1, au: 1 },
      { depth: 75, au: 6 },
      { from: 100, to: 101, au: 5 },
    ]);
    const partial = [{ from: 0, depth: 10, au: 1 }, { to: 100, depth: 11, au: 3 }, { depth: 12, au: 5 }];
    expect(mergeBaselodeStripLogPoints(partial, 1)).toEqual([{ depth: 11, au: 3 }]);
  });

  it('sorts samples by their depth and counts overlapping category intervals once', () => {
    const points = [{ from: 0, depth: 100, au: 1 }, { depth: 1, au: 2 }, { depth: 2, au: 4 }];
    expect(mergeBaselodeStripLogPoints(points, 2)).toEqual([
      { depth: 1.5, au: 3 },
      { from: 0, depth: 100, au: 1 },
    ]);
    const overlapping = [
      { from: 0, to: 4, lith: 'A' },
      { from: 1, to: 5, lith: 'A' },
      { from: 5, to: 11, lith: 'B' },
    ];
    expect(mergeBaselodeStripLogPoints(overlapping, 1)[0].lith).toBe('B');
  });

  it('places and reads rows as the strip-log renderer does', () => {
    expect(mergeBaselodeStripLogPoints([{ md: 1, au: 1 }, { md: 2, au: 3 }], 1)).toEqual([{ depth: 1.5, au: 2 }]);
    const named = [{ samp_from: 0, samp_to: 1, au: 1 }, { samp_from: 1, samp_to: 3, au: '4' }];
    expect(mergeBaselodeStripLogPoints(named, 1)).toEqual([{ from: 0, to: 3, au: 3 }]);
    const reversed = [{ from: 5, to: 3, au: 100 }, { depth: 1, au: 2 }, { depth: 2, au: 4 }];
    expect(mergeBaselodeStripLogPoints(reversed, 1)).toEqual([{ depth: 1.5, au: 3 }]);
  });

  it('treats floating-point noise between intervals as contiguous', () => {
    const points = Array.from({ length: 10 }, (_, i) => ({ from: i * 0.1, to: i * 0.1 + 0.1, au: 1 }));
    expect(mergeBaselodeStripLogPoints(points, 1)).toHaveLength(1);
  });

  it('leaves short holes alone and rejects bad input', () => {
    const points = [{ from: 0, to: 1, cu: 1 }];
    expect(mergeBaselodeStripLogPoints(points, 1)).toEqual(points);
    expect(() => mergeBaselodeStripLogPoints(points, 0)).toThrow(TypeError);
    expect(() => mergeBaselodeStripLogPoints([{ from: 0 }, null], 1)).toThrow(TypeError);
  });

  it('handles a run longer than the call stack allows to spread', () => {
    const points = Array.from({ length: 200000 }, (_, index) => ({ from: index, to: index + 1, cu: 1 }));
    expect(mergeBaselodeStripLogPoints(points, 1)).toEqual([{ from: 0, to: 200000, cu: 1 }]);
  });
});
