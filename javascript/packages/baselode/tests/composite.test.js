/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest';
import { compositeIntervals } from '../src/data/composite.js';
// Cases shared with test/test_drill_composite.py.
import shared from '../../../../test/data/drill_composite_cases.json';

function intervals(holeId, edges, values, domains) {
  const out = [];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const row = { hole_id: holeId, from: edges[i], to: edges[i + 1], value: values[i] };
    if (domains) row.domain = domains[i];
    out.push(row);
  }
  return out;
}

function jsOptions({ boundary_col: boundaryCol, ...rest }) {
  return boundaryCol === undefined ? rest : { ...rest, boundaryCol };
}

describe('shared compositing cases', () => {
  it.each(shared.cases.map((item) => [item.name, item]))('%s', (_name, item) => {
    const options = jsOptions(item.options);
    // Leave the options argument out when a case has none, as callers may.
    const run = () => (Object.keys(options).length
      ? compositeIntervals(item.rows, shared.value_col, options)
      : compositeIntervals(item.rows, shared.value_col));
    if (item.error) {
      expect(run).toThrow(new RegExp(item.error, 'i'));
      return;
    }
    const out = run();
    expect(out).toHaveLength(item.expected.length);
    item.expected.forEach((want, index) => {
      expect(Object.keys(out[index]).sort()).toEqual(Object.keys(want).sort());
      for (const [key, value] of Object.entries(want)) {
        if (typeof value === 'number') expect(out[index][key]).toBeCloseTo(value, 9);
        else expect(out[index][key]).toBe(value);
      }
    });
  });
});

describe('compositeIntervals', () => {
  it('defaults to soft mode', () => {
    const data = intervals('A', [0, 1, 2, 3], [1, 2, 3]);
    expect(compositeIntervals(data, 'value', { length: 1.5 })).toEqual(
      compositeIntervals(data, 'value', { length: 1.5, mode: 'soft' }),
    );
  });

  it('rejects NaN and infinite lengths', () => {
    const data = intervals('A', [0, 1, 2], [1, 2]);
    expect(() => compositeIntervals(data, 'value', { length: NaN })).toThrow(/length/);
    expect(() => compositeIntervals(data, 'value', { length: Infinity })).toThrow(/length/);
  });
});
