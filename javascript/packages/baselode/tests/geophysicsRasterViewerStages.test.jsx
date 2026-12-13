/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, create as createTestRenderer } from 'react-test-renderer';

// Count calls to each render stage the viewer memoises.
const calls = vi.hoisted(() => ({}));
const counted = (name, fn) => (...args) => { calls[name] = (calls[name] ?? 0) + 1; return fn(...args); };
vi.mock('../src/viz/geophysicsColorScales.js', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    sortedGeophysicsValues: counted('sort', original.sortedGeophysicsValues),
    createGeophysicsStretchFromSorted: counted('stretch', original.createGeophysicsStretchFromSorted),
  };
});
vi.mock('../src/viz/geophysicsRasterViz.js', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    geophysicsBandRatios: counted('ratios', original.geophysicsBandRatios),
    geophysicsBandGradients: counted('gradients', original.geophysicsBandGradients),
    geophysicsZFactorFromGradients: counted('autoZ', original.geophysicsZFactorFromGradients),
    geophysicsShadeFromGradients: counted('shade', original.geophysicsShadeFromGradients),
    colorGeophysicsRatios: counted('colour', original.colorGeophysicsRatios),
  };
});

const { GeophysicsRasterViewer } = await import('../src/viz/GeophysicsRasterViewer.jsx');
const { renderGeophysicsRaster } = await import('../src/viz/geophysicsRasterViz.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const raster = {
  data: [Array.from({ length: 15 }, (_, r) => Array.from({ length: 20 }, (_, c) => (
    (r * 3 + c) % 11 === 0 ? null : Math.sin(r / 3) * 40 + Math.cos(c / 4) * 25 + ((r * 7 + c * 5) % 9)
  )))],
  transform: [25, 0, 500000, 0, -25, 7000000],
};

let restoreImageData = null;
beforeAll(() => {
  if (typeof globalThis.ImageData === 'undefined') {
    globalThis.ImageData = class ImageData {
      constructor(data, width, height) { Object.assign(this, { data, width, height }); }
    };
    restoreImageData = () => { delete globalThis.ImageData; };
  }
});
afterAll(() => restoreImageData?.());

describe('geophysics raster viewer stages', () => {
  it('recomputes only the stages a change affects, with the same pixels as renderGeophysicsRaster', async () => {
    const drawn = [];
    const canvas = { getContext: () => ({ putImageData: (image) => drawn.push(image.data) }) };
    let view = {
      palette: 'viridis',
      stretch: { mode: 'relative', low: 2, high: 98 },
      hillshade: { enabled: true, azimuth: 315, altitude: 45, strength: 0.65, zFactor: 'auto' },
    };
    const element = () => <GeophysicsRasterViewer raster={raster} value={view} onViewChange={() => {}} />;
    let renderer;
    await act(async () => {
      renderer = createTestRenderer(element(), { createNodeMock: () => canvas });
    });
    const step = async (patch) => {
      view = { ...view, ...patch };
      for (const key of Object.keys(calls)) delete calls[key];
      await act(async () => renderer.update(element()));
      const counts = { ...calls };
      expect(Array.from(drawn.at(-1))).toEqual(Array.from(renderGeophysicsRaster(raster, view).data));
      return counts;
    };
    const ignored = ['sort', 'stretch', 'ratios', 'gradients', 'autoZ', 'shade', 'colour'];
    const only = (counts) => Object.fromEntries(ignored.map((k) => [k, counts[k] ?? 0]));

    expect(only(await step({ hillshade: { ...view.hillshade, strength: 0.3 } })))
      .toEqual({ sort: 0, stretch: 0, ratios: 0, gradients: 0, autoZ: 0, shade: 0, colour: 1 });
    expect(only(await step({ hillshade: { ...view.hillshade, azimuth: 90 } })))
      .toEqual({ sort: 0, stretch: 0, ratios: 0, gradients: 0, autoZ: 0, shade: 1, colour: 1 });
    expect(only(await step({ palette: 'magma', reversePalette: true })))
      .toEqual({ sort: 0, stretch: 0, ratios: 0, gradients: 0, autoZ: 0, shade: 0, colour: 1 });
    expect(only(await step({ stretch: { mode: 'equalize' } })))
      .toEqual({ sort: 0, stretch: 1, ratios: 1, gradients: 0, autoZ: 0, shade: 0, colour: 1 });
    expect(only(await step({ hillshade: { ...view.hillshade, zFactor: 0.05 } })))
      .toEqual({ sort: 0, stretch: 0, ratios: 0, gradients: 0, autoZ: 0, shade: 1, colour: 1 });
    expect(only(await step({ hillshade: { ...view.hillshade, enabled: false } })))
      .toEqual({ sort: 0, stretch: 0, ratios: 0, gradients: 0, autoZ: 0, shade: 0, colour: 1 });
    // An unchanged view recomputes nothing.
    expect(only(await step({}))).toEqual({ sort: 0, stretch: 0, ratios: 0, gradients: 0, autoZ: 0, shade: 0, colour: 0 });
  });
});
