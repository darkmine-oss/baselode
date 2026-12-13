import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  normalizeDrillholeRenderOptions,
  setDrillholeColorBy,
  setDrillholes,
  splitCategoricalSegment,
} from '../src/viz/drillholeScene.js';
import { buildDrillholeColorLayer } from '../src/viz/drillholeColorTexture.js';

describe('splitCategoricalSegment', () => {
  it('subdivides a sparse survey segment at every geology boundary', () => {
    const p1 = new THREE.Vector3(0, 0, 0); p1.md = 0;
    const p2 = new THREE.Vector3(0, 0, -126); p2.md = 126;
    const slices = splitCategoricalSegment(p1, p2, [
      { from: 0, to: 60, value: 'CLAY' },
      { from: 60, to: 100, value: 'SAND' },
      { from: 100, to: 126, value: 'SAPROLITE' },
    ]);

    expect(slices.map((slice) => [slice.p1.md, slice.p2.md, slice.category])).toEqual([
      [0, 60, 'CLAY'],
      [60, 100, 'SAND'],
      [100, 126, 'SAPROLITE'],
    ]);
    expect(slices.map((slice) => slice.p2.z)).toEqual([-60, -100, -126]);
  });

  it('keeps the correct physical direction when measured depth decreases between points', () => {
    const p1 = new THREE.Vector3(0, 0, -126); p1.md = 126;
    const p2 = new THREE.Vector3(0, 0, 0); p2.md = 0;
    const slices = splitCategoricalSegment(p1, p2, [{ from: 0, to: 126, value: 'CLAY' }]);
    expect(slices).toHaveLength(1);
    expect(slices[0].p1.z).toBe(-126);
    expect(slices[0].p2.z).toBe(0);
  });

  it('merges adjacent source intervals with the same category', () => {
    const p1 = new THREE.Vector3(0, 0, 0); p1.md = 0;
    const p2 = new THREE.Vector3(0, 0, -30); p2.md = 30;
    const slices = splitCategoricalSegment(p1, p2, [
      { from: 0, to: 10, value: 'CLAY' },
      { from: 10, to: 20, value: 'CLAY' },
      { from: 20, to: 30, value: 'SAND' },
    ]);
    expect(slices.map((slice) => [slice.p1.md, slice.p2.md, slice.category])).toEqual([
      [0, 20, 'CLAY'],
      [20, 30, 'SAND'],
    ]);
  });
});

describe('normalizeDrillholeRenderOptions', () => {
  it('keeps the assay-presence selector out of categorical rendering mode', () => {
    const options = normalizeDrillholeRenderOptions({
      selectedAssayVariable: '__HAS_ASSAY__',
      isCategoricalVariable: true,
    });

    expect(options.isCategoricalVariable).toBe(false);
  });
});

describe('setDrillholeColorBy', () => {
  const sceneWithHoles = (maxTextureSize, precision = 'highp') => {
    const sceneCtx = {
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      controls: { target: new THREE.Vector3(), update() {} },
      renderer: { capabilities: { maxTextureSize, precision }, domElement: { clientWidth: 100, clientHeight: 100 } },
      blocks: [],
      drillLines: [],
      drillMeshes: [],
      structuralMeshes: [],
      stripLogGroups: [],
    };
    setDrillholes(sceneCtx, ['H0', 'H1', 'H2'].map((id, i) => ({
      id,
      points: [{ x: i * 10, y: 0, z: 0, md: 0 }, { x: i * 10, y: 0, z: -100, md: 100 }],
    })), { preserveView: false });
    return sceneCtx;
  };
  const colourBy = (sceneCtx, variable) => setDrillholeColorBy(sceneCtx, {
    selectedAssayVariable: variable,
    isCategoricalVariable: true,
    assayIntervalsByHole: {
      H0: Array.from({ length: 40 }, (_, k) => ({ from: k * 2.5, to: k * 2.5 + 1.3, value: `${variable}${k % 3}` })),
      H1: [{ from: 3.7, to: 61.1, value: `${variable}1` }],
      H2: [{ from: 0, to: 100, value: `${variable}2` }],
    },
  });

  it('starts the crossfade after packing the new colour textures', () => {
    const sceneCtx = sceneWithHoles(8); // tiny GPU limit: packing downsamples and warns
    colourBy(sceneCtx, 'a');
    let clock = 0;
    let packedAt = null;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => { clock += 10; return clock; });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { packedAt = clock; });
    try {
      colourBy(sceneCtx, 'b');
    } finally {
      now.mockRestore();
      warn.mockRestore();
    }
    expect(packedAt).not.toBeNull();
    expect(sceneCtx.drillholeLayer.crossfade.start).toBeGreaterThan(packedAt);
  });

  it('draws a downsampled layer at the same resolution in both levels of detail', () => {
    const sceneCtx = sceneWithHoles(8);
    let warnings = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { warnings += 1; });
    try {
      colourBy(sceneCtx, 'a');
    } finally {
      warn.mockRestore();
    }
    const { colorLayer } = sceneCtx.drillholeLayer;
    expect(colorLayer.downsampledFrom).toBe(1024);
    expect(colorLayer.width).toBeLessThan(1024);
    expect(colorLayer.intervalData).toHaveLength(colorLayer.width * 3);
    expect(warnings).toBe(1);
  });

  it('paints a downsampled layer from the intervals at the coarser width', () => {
    const sceneCtx = sceneWithHoles(8);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      colourBy(sceneCtx, 'a');
    } finally {
      warn.mockRestore();
    }
    const { colorLayer } = sceneCtx.drillholeLayer;
    const direct = buildDrillholeColorLayer(sceneCtx.drillholeLayer.holes, {
      mode: 'categorical',
      variable: 'a',
      intervalsByHole: {
        H0: Array.from({ length: 40 }, (_, k) => ({ from: k * 2.5, to: k * 2.5 + 1.3, value: `a${k % 3}` })),
        H1: [{ from: 3.7, to: 61.1, value: 'a1' }],
        H2: [{ from: 0, to: 100, value: 'a2' }],
      },
      depthTexels: colorLayer.width,
    });
    expect(colorLayer.downsampledFrom).toBe(1024);
    expect(Array.from(colorLayer.intervalData)).toEqual(Array.from(direct.intervalData));
  });

  it('releases the previous textures when a running crossfade is cut short', () => {
    const sceneCtx = sceneWithHoles(4096);
    colourBy(sceneCtx, 'a');
    const firstLayout = sceneCtx.drillholeLayer.textures.layout;
    let disposed = 0;
    firstLayout.addEventListener('dispose', () => { disposed += 1; });
    setDrillholeColorBy(sceneCtx, { selectedAssayVariable: '' }); // fades out to base colours
    expect(sceneCtx.drillholeLayer.textures.prevLayout).toBe(firstLayout);
    colourBy(sceneCtx, 'b'); // before that fade ends
    expect(disposed).toBe(1);
    expect(sceneCtx.drillholeLayer.textures.prevLayout).toBeNull();
    expect(sceneCtx.drillholeLayer.uniforms.uIntervalLayoutPrev.value).toBeNull();
  });

  it('keeps one texture row per hole on renderers without high-precision floats', () => {
    const sceneCtx = sceneWithHoles(4096, 'mediump');
    colourBy(sceneCtx, 'a');
    const { textures, uniforms, colorLayer } = sceneCtx.drillholeLayer;
    expect([textures.hole.image.width, textures.hole.image.height]).toEqual([3, 1]);
    expect(uniforms.uHoleTexSize.value.x).toBe(0);
    expect([textures.interval.image.width, textures.interval.image.height]).toEqual([1024, 3]);
    expect(textures.interval.image.data).toBe(colorLayer.intervalData);
    expect(textures.layout).toBeNull();
    expect(uniforms.uIntervalPacked.value).toBe(0);
  });

  it('keeps one texture row per hole when packing would not save memory', () => {
    const sceneCtx = sceneWithHoles(4096);
    // Every row changes value at an odd texel of a continuous ramp: no row
    // packs smaller, so the layout texture would only add bytes.
    setDrillholeColorBy(sceneCtx, {
      selectedAssayVariable: 'grade',
      isCategoricalVariable: false,
      scaleMode: 'linear',
      continuous: true,
      assayIntervalsByHole: Object.fromEntries(['H0', 'H1', 'H2'].map((id, i) => [id, [{ from: ((2 * i + 1) * 100) / 1024 + 0.01, to: 99, value: i + 1 }]])),
    });
    const { textures, uniforms, colorLayer } = sceneCtx.drillholeLayer;
    expect([textures.interval.image.width, textures.interval.image.height]).toEqual([1024, 3]);
    expect(textures.interval.image.data).toBe(colorLayer.intervalData);
    expect(textures.layout).toBeNull();
    expect(uniforms.uIntervalPacked.value).toBe(0);
    // A layer that does pack smaller switches back to packed textures.
    colourBy(sceneCtx, 'a');
    expect(sceneCtx.drillholeLayer.textures.layout).not.toBeNull();
    expect(uniforms.uIntervalPacked.value).toBe(1);
    expect(uniforms.uIntervalPackedPrev.value).toBe(0);
  });

  it('sizes the per-hole textures to the GPU limit', () => {
    const sceneCtx = sceneWithHoles(2);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      colourBy(sceneCtx, 'a');
    } finally {
      warn.mockRestore();
    }
    const { textures } = sceneCtx.drillholeLayer;
    expect([textures.hole.image.width, textures.hole.image.height]).toEqual([2, 2]);
    expect([textures.layout.image.width, textures.layout.image.height]).toEqual([2, 2]);
  });
});
