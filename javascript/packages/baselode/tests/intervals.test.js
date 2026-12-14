/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest';
import {
  intervalLength,
  fromToMidpoints,
  detectGaps,
  detectOverlaps,
  splitAt,
  clip,
  mergeTables,
} from '../src/data/intervals.js';
// Cases shared with test/test_drill_intervals.py.
import shared from '../../../../test/data/drill_interval_cases.json';

const makeRow = (hole_id, from, to, grade) => ({ hole_id, from, to, grade });

function run(item) {
  switch (item.call) {
    case 'interval_length': return intervalLength(item.rows);
    case 'from_to_midpoints': return fromToMidpoints(item.rows);
    case 'detect_gaps': return item.options ? detectGaps(item.rows, { minGap: item.options.min_gap }) : detectGaps(item.rows);
    case 'detect_overlaps': return detectOverlaps(item.rows);
    case 'split_at': return splitAt(item.rows, item.depths);
    case 'clip': return clip(item.rows, item.from_depth, item.to_depth);
    case 'merge_tables': return mergeTables(item.tables);
    default: throw new Error(`unknown call ${item.call}`);
  }
}

function expectSame(actual, expected) {
  if (expected === null) expect(actual).toBeNull();
  else if (typeof expected === 'number') expect(actual).toBeCloseTo(expected, 9);
  else expect(actual).toBe(expected);
}

describe('shared interval cases', () => {
  it.each(shared.cases.map((item) => [item.name, item]))('%s', (_name, item) => {
    const result = run(item);
    expect(result).toHaveLength(item.expected.length);
    item.expected.forEach((want, index) => {
      if (typeof want === 'number') {
        expectSame(result[index], want);
        return;
      }
      for (const [key, value] of Object.entries(want)) expectSame(result[index][key], value);
    });
  });
});

describe('splitAt', () => {
  it('accepts an array of {hole_id, depth} rows', () => {
    const out = splitAt(
      [makeRow('A', 0, 10, 0.1), makeRow('B', 0, 10, 0.2)],
      [{ hole_id: 'A', depth: 4 }, { hole_id: 'B', depth: 6 }],
    );
    const fromsA = out.filter((row) => row.hole_id === 'A').map((row) => row.from);
    const fromsB = out.filter((row) => row.hole_id === 'B').map((row) => row.from);
    expect(fromsA).toEqual([0, 4]);
    expect(fromsB).toEqual([0, 6]);
  });
});

describe('mergeTables', () => {
  it('returns empty when given no tables', () => {
    expect(mergeTables({})).toEqual([]);
  });
});
