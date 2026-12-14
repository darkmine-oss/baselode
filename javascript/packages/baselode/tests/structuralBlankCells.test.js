/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Blank dip/azimuth cells are missing readings, not 0° measurements.
import { describe, expect, it } from 'vitest';
import { parseStructuralCSV, parseStructuralPointsCSV } from '../src/data/structuralLoader.js';
import { buildTadpoleConfig } from '../src/viz/structuralViz.js';

const CSV = [
  'hole_id,depth,alpha,beta,dip,azimuth',
  'H1,10,40,120,55,200',
  'H1,20,30,90,,',
  'H1,,45,100,60,10',
  'H1,30,35,80, , ',
].join('\n');

describe('structural loader blank cells', () => {
  const rowsOf = async (result) => (Array.isArray(result) ? result : result.rows);
  for (const [name, parse] of [['parseStructuralCSV', parseStructuralCSV], ['parseStructuralPointsCSV', parseStructuralPointsCSV]]) {
    it(`${name} keeps blank dip/azimuth as null and drops rows without a depth`, async () => {
      const rows = await rowsOf(await parse(CSV));
      expect(rows.map((r) => r.depth)).toEqual([10, 20, 30]);
      expect(rows.map((r) => [r.dip, r.azimuth])).toEqual([[55, 200], [null, null], [null, null]]);
      // alpha/beta survive, so callers can still derive the orientation
      expect(rows[1]).toMatchObject({ alpha: 30, beta: 90 });
    });
  }

  it('leaves unmeasured rows out of the tadpole log', async () => {
    const { rows } = await parseStructuralCSV(CSV);
    const { data } = buildTadpoleConfig(rows);
    expect(data.flatMap((t) => t.y)).toEqual([10]);
  });
});

describe('tadpole dip axis', () => {
  it('is pinned, so equal dips do not collapse it', () => {
    const { layout } = buildTadpoleConfig([{ depth: 1, dip: 0, azimuth: 0 }, { depth: 2, dip: 0, azimuth: 90 }]);
    expect(layout.xaxis.range).toEqual([-2, 95]);
    expect(layout.xaxis.autorange).toBeUndefined();
  });

  it('skips non-numeric readings instead of breaking the axis', () => {
    const { data, layout } = buildTadpoleConfig([
      { depth: 1, dip: 40, azimuth: 10 },
      { depth: 2, dip: 'N/A', azimuth: 10 },
      { depth: 3, dip: 30, azimuth: '' },
    ]);
    expect(data.flatMap((t) => t.y)).toEqual([1]);
    expect(layout.xaxis.range).toEqual([-2, 95]);
  });

  it('widens to fit long tails', () => {
    const { layout } = buildTadpoleConfig([{ depth: 1, dip: 90, azimuth: 90 }], { tailScale: 10 });
    expect(layout.xaxis.range[1]).toBeCloseTo(100);
  });

  it('widens for negative dips', () => {
    const { layout } = buildTadpoleConfig([{ depth: 1, dip: -30, azimuth: 0 }]);
    expect(layout.xaxis.range).toEqual([-95, 95]);
  });
});
