/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import { IDWVolumeRenderer } from '../src/renderers/IDWVolumeRenderer.js';

function grid(n = 4) {
  const total = n * n * n;
  return {
    dims: [n, n, n],
    values: Float32Array.from({ length: total }, (_, i) => i / total),
    nodataMask: Uint8Array.from({ length: total }, (_, i) => (i % 7 === 0 ? 1 : 0)),
    bounds: { min: [0, 0, 0], size: [10, 10, 10] },
  };
}

// The first render, through a renderer that does or does not report the
// float-linear extension.
function render(volume, floatLinear) {
  const renderer = floatLinear === null
    ? {}
    : { extensions: { has: (name) => (name === 'OES_texture_float_linear' ? floatLinear : true) } };
  volume.object3D.onBeforeRender(renderer, new THREE.Scene(), new THREE.PerspectiveCamera());
}

describe('IDW volume texture filtering', () => {
  it('keeps hardware linear filtering where the GPU filters float textures', () => {
    const volume = new IDWVolumeRenderer();
    volume.setGrid(grid());
    const tex = volume._texture;
    const version = tex.version;
    render(volume, true);
    expect(tex.minFilter).toBe(THREE.LinearFilter);
    expect(tex.magFilter).toBe(THREE.LinearFilter);
    expect(tex.type).toBe(THREE.FloatType);
    expect(tex.version).toBe(version); // not re-uploaded
    expect(volume._material.uniforms.uManualFilter.value).toBe(0);
  });

  it('samples nearest and filters in the shader without float-linear support', () => {
    const volume = new IDWVolumeRenderer();
    volume.setGrid(grid());
    const tex = volume._texture;
    const version = tex.version;
    render(volume, false);
    expect(tex.minFilter).toBe(THREE.NearestFilter);
    expect(tex.magFilter).toBe(THREE.NearestFilter);
    expect(tex.type).toBe(THREE.FloatType); // values stay exact
    expect(tex.version).toBeGreaterThan(version); // re-uploaded with the new filters
    expect(volume._material.uniforms.uManualFilter.value).toBe(1);
    // A later grid gets the same treatment straight away.
    volume.setGrid(grid(6));
    expect(volume._texture.minFilter).toBe(THREE.NearestFilter);
    expect(volume._texture.magFilter).toBe(THREE.NearestFilter);
    // Later renders change nothing.
    const later = volume._texture.version;
    render(volume, false);
    expect(volume._texture.version).toBe(later);
  });

  it('follows the context it is drawn with', () => {
    const volume = new IDWVolumeRenderer();
    volume.setGrid(grid());
    render(volume, true);
    expect(volume._texture.minFilter).toBe(THREE.LinearFilter);
    render(volume, false); // another context, or a restored one without the extension
    expect(volume._texture.minFilter).toBe(THREE.NearestFilter);
    expect(volume._material.uniforms.uManualFilter.value).toBe(1);
    render(volume, true);
    expect(volume._texture.minFilter).toBe(THREE.LinearFilter);
    expect(volume._material.uniforms.uManualFilter.value).toBe(0);
  });

  it('assumes hardware filtering when the renderer cannot say', () => {
    const volume = new IDWVolumeRenderer();
    volume.setGrid(grid());
    render(volume, null);
    expect(volume._texture.minFilter).toBe(THREE.LinearFilter);
    expect(volume._material.uniforms.uManualFilter.value).toBe(0);
  });

  it('filters by hand with texel fetches only when told to', () => {
    const { fragmentShader } = new IDWVolumeRenderer()._material;
    expect(fragmentShader).toContain('uniform int       uManualFilter;');
    expect(fragmentShader).toContain('if (uManualFilter == 0) return texture(uVolumeTex, uvw).r;');
    expect(fragmentShader.match(/texelFetch\(uVolumeTex/g)).toHaveLength(9); // one voxel in block mode, eight to filter
    expect(fragmentShader).toContain('if (uBlockMode == 1) {\n    return texelFetch(uVolumeTex, clamp(ivec3(floor(pos * uVolumeDims)), ivec3(0), size - 1), 0).r;');
    expect(fragmentShader).toContain('float raw = sampleVolume(uvw, pos);');
  });
});
