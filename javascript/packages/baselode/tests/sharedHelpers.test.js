/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest';
import { NUMERIC_BOUND, clone, isPortableNumber, producer } from '../src/data/geophysicsShared.js';
import { toFiniteNumber } from '../src/data/csvRowUtils.js';

describe('geophysicsShared', () => {
  it('checks portable numbers as Python does', () => {
    expect(NUMERIC_BOUND).toBe(1e100);
    for (const value of [1.5, -1e100, 3]) expect(isPortableNumber(value)).toBe(true);
    for (const value of [1e101, true, '1', NaN, Infinity, null]) expect(isPortableNumber(value)).toBe(false);
  });

  it('deep-copies JSON values', () => {
    const source = { a: [1, { b: 2 }] };
    const copy = clone(source);
    expect(copy).toEqual(source);
    expect(copy.a).not.toBe(source.a);
  });

  it('returns a fresh producer block each time', () => {
    expect(producer()).toEqual({ library: 'baselode', version: expect.any(String), algorithm_version: 1 });
    expect(producer()).not.toBe(producer());
  });
});

describe('toFiniteNumber', () => {
  it('reads finite numbers and falls back otherwise', () => {
    expect(toFiniteNumber('2.5')).toBe(2.5);
    expect(toFiniteNumber('x')).toBeUndefined();
    expect(toFiniteNumber(Infinity, null)).toBeNull();
    expect(toFiniteNumber(null)).toBe(0);
  });
});
