/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it, vi } from 'vitest';

// Builds resolve when the test says, to finish them out of order.
const builds = [];
vi.mock('../src/interpolation/buildVoxelGrid.js', async (importOriginal) => ({
  ...(await importOriginal()),
  buildVoxelGrid: vi.fn((sampler, bounds, dims) => new Promise((resolve) => {
    builds.push((tag) => resolve({
      bounds: { ...bounds, tag }, dims, voxelSize: [1, 1, 1],
      values: new Float32Array(dims[0] * dims[1] * dims[2]),
      nodataMask: new Uint8Array(dims[0] * dims[1] * dims[2]),
    }));
  })),
}));

const { IDWVolumeLayer } = await import('../src/layers/IDWVolumeLayer.js');

describe('IDWVolumeLayer.rebuild', () => {
  it('keeps the newest grid when an older build finishes last', async () => {
    const samples = [{ x: 0, y: 0, z: 0, value: 1 }, { x: 10, y: 10, z: 10, value: 2 }];
    const layer = new IDWVolumeLayer({ samples, grid: { dims: [2, 2, 2] } });
    const first = layer.rebuild();
    const second = layer.rebuild();
    builds[1]('second');
    await second;
    builds[0]('first');
    await first;
    expect(layer.getBounds().tag).toBe('second');
    layer.dispose();
  });
});
