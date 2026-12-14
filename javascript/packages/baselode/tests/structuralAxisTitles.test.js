/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Structural strip logs keep their string axis titles ("Depth (m)", "Dip (°)").
import { describe, expect, it } from 'vitest';

import {
  buildCommentsConfig,
  buildDepthAnnotationsConfig,
  buildDipAzimuthConfig,
  buildPointLogConfig,
  buildStructuralStripConfig,
} from '../src/viz/structuralViz.js';

const configs = {
  structuralStrip: () => buildStructuralStripConfig([{ from: 0, to: 5, structure_type: 'joint' }]),
  comments: () => buildCommentsConfig([{ from: 0, to: 5, comments: 'fresh' }]),
  pointLog: () => buildPointLogConfig({ rows: [{ depth: 3, defect: 'joint' }] }),
  depthAnnotations: () => buildDepthAnnotationsConfig({ rows: [{ depth: 3, comments: 'vein' }] }),
  dipAzimuth: () => buildDipAzimuthConfig({ rows: [{ depth: 3, dip: 40, azimuth: 120 }] }),
};

describe('structural strip log axis titles', () => {
  for (const [name, build] of Object.entries(configs)) {
    it(`${name} keeps the depth axis title as text with the strip-log font`, () => {
      const { layout } = build();
      expect(layout.yaxis.title.text).toBe('Depth (m)');
      expect(layout.yaxis.title.font.size).toBe(11);
      expect(Object.keys(layout.yaxis.title)).not.toContain('0');
    });
  }

  it('keeps the dip axis title on the dip / azimuth log', () => {
    const { layout } = configs.dipAzimuth();
    expect(layout.xaxis.title.text).toBe('Dip (°)');
    expect(layout.xaxis.title.standoff).toBe(6);
  });
});
