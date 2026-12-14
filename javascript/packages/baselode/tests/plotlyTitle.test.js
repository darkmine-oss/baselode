/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// plotly.js 3 ignores titles given as plain strings, so every layout the
// library builds must use title objects.
import { describe, expect, it } from 'vitest';
import { plotlyTitle } from '../src/viz/plotlyTitle.js';
import {
  buildCompositionConfig,
  buildMultiAssayConfig,
  buildTwoCurveFillConfig,
} from '../src/viz/drillholeViz.js';
import {
  buildCommentsConfig,
  buildDepthAnnotationsConfig,
  buildDipAzimuthConfig,
  buildPointLogConfig,
  buildStructuralStripConfig,
  buildTadpoleConfig,
} from '../src/viz/structuralViz.js';

function stringTitles(value, path = 'layout', found = []) {
  if (!value || typeof value !== 'object') return found;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'title' && typeof child === 'string') found.push(`${path}.${key}`);
    else if (key !== 'template') stringTitles(child, `${path}.${key}`, found);
  }
  return found;
}

const points = [
  { from: 0, to: 10, z: 5, val: 1, density: 1, neutron: 3, sand: 2, silt: 1, clay: 1 },
  { from: 10, to: 20, z: 15, val: 2, density: 3, neutron: 1, sand: 0, silt: 2, clay: 1 },
];
const hole = { id: 'H1', points };

const builders = {
  tadpole: () => buildTadpoleConfig([{ depth: 10, dip: 45, azimuth: 90 }, { depth: 20, dip: 60, azimuth: 180 }]),
  structuralStrip: () => buildStructuralStripConfig([{ from: 0, to: 5, structure_type: 'joint' }], { title: 'Structures' }),
  comments: () => buildCommentsConfig([{ from: 0, to: 5, comments: 'fresh' }]),
  pointLog: () => buildPointLogConfig({ rows: [{ depth: 3, defect: 'joint' }], title: 'Points' }),
  depthAnnotations: () => buildDepthAnnotationsConfig({ rows: [{ depth: 3, comments: 'vein' }], title: 'Notes' }),
  dipAzimuth: () => buildDipAzimuthConfig({ rows: [{ depth: 3, dip: 40, azimuth: 120 }], title: 'Dip' }),
  twoCurveFill: () => buildTwoCurveFillConfig({ hole, propertyA: 'density', propertyB: 'neutron', title: 'Fill' }),
  composition: () => buildCompositionConfig({ hole, properties: ['sand', 'silt', 'clay'], title: 'Composition' }),
  compositionRaw: () => buildCompositionConfig({ hole, properties: ['sand', 'silt', 'clay'], normalize: false }),
  multiAssay: () => buildMultiAssayConfig({ series: [{ property: 'Au_ppm', points }, { property: 'Cu_pct', points }], mode: 'multi-line' }),
};

describe('plotlyTitle', () => {
  it('wraps strings, passes objects through and drops empty titles', () => {
    expect(plotlyTitle('Depth (m)')).toEqual({ text: 'Depth (m)' });
    const title = { text: 'Dip', font: { size: 11 } };
    expect(plotlyTitle(title)).toBe(title);
    expect(plotlyTitle('')).toBeUndefined();
    expect(plotlyTitle(undefined)).toBeUndefined();
  });
});

describe('library layouts use title objects', () => {
  for (const [name, build] of Object.entries(builders)) {
    it(`${name} has no plain-string titles`, () => {
      expect(stringTitles(build().layout)).toEqual([]);
    });
  }

  it('lets a strip-log chart title push the top margin open', () => {
    for (const name of ['pointLog', 'depthAnnotations', 'dipAzimuth']) {
      const { layout } = builders[name]();
      expect(layout.title.automargin).toBe(true);
      expect(layout.title.text).toBeTruthy();
    }
    expect(builders.comments().layout.title).toBeUndefined();
  });

  it('keeps the tadpole axis titles', () => {
    const { layout } = builders.tadpole();
    expect(layout.xaxis.title.text).toBe('Dip (°)');
    expect(layout.yaxis.title.text).toBe('Depth (m)');
  });
});
