/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildDrillholeTubeGeometry } from '../src/viz/drillholeTubeGeometry.js';
import { buildDrillholeLines } from '../src/viz/drillholeLineLod.js';
import {
  buildDrillholeColorLayer, holeBaseColor, NO_DATA_COLOR, sampleLayerColorBytes,
} from '../src/viz/drillholeColorTexture.js';
import {
  clearDrillholes, setDrillholes, setDrillholeColorBy, setDrillholeFilter,
  setSelectedDrillhole, updateDrillholeFrame,
} from '../src/viz/drillholeScene.js';

const holes = [0, 1].map(i => ({
  id: 'H' + i,
  points: [
    { x: i * 100, y: 0, z: 0, md: 0 },
    { x: i * 100, y: 0, z: -10, md: 10 },
    { x: i * 100 + 30, y: 0, z: -10, md: 40 },
  ],
}));

function segmentColour(lines, segment) {
  return new THREE.Color().fromBufferAttribute(lines.geometry.getAttribute('instanceColorStart'), segment);
}

describe('drillhole overview colours', () => {
  it('keeps the same plain palette in linear tube textures and sRGB line samples', () => {
    const base = holeBaseColor(0);
    const rgb = sampleLayerColorBytes(null, 0, 0.5);
    expect(rgb).toEqual([208, 57, 57]);
    expect(new THREE.Color().setRGB(...rgb.map(c => c / 255), THREE.SRGBColorSpace).getHex()).toBe(base.getHex());
    const custom = new THREE.Color('#80b7ff');
    expect(sampleLayerColorBytes(null, 0, 0.5, custom)).toEqual([128, 183, 255]);
    expect(custom.getHexString()).toBe('80b7ff');
  });

  it('preserves palette colours when zooming and selecting, with ghosting reserved for filters', () => {
    const ctx = {
      scene: new THREE.Scene(),
      blocks: [], drillLines: [], drillMeshes: [], structuralMeshes: [], stripLogGroups: [],
      camera: new THREE.OrthographicCamera(-500, 500, 500, -500, 1, 10000),
      renderer: { domElement: { clientWidth: 400, clientHeight: 400 } },
    };
    setDrillholes(ctx, holes, { radius: 1, labels: false, collars: false, preserveView: true });
    const layer = ctx.drillholeLayer;
    const zoom = (value) => {
      ctx.camera.zoom = value;
      updateDrillholeFrame(ctx, { viewportHeight: 400 });
    };
    zoom(1);
    expect(layer.lod.active).toBe(true);
    expect(layer.lines.material.toneMapped).toBe(false);
    expect(layer.mesh.material.toneMapped).toBe(false);
    expect(segmentColour(layer.lines, 2).getHex()).toBe(new THREE.Color().fromArray(layer.holeTexData, 4).getHex());
    setSelectedDrillhole(ctx, 'H0');
    setDrillholeColorBy(ctx, {
      selectedAssayVariable: 'Lithology', isCategoricalVariable: true,
      categoryColorMap: { BAS: '#52c2db' },
      assayIntervalsByHole: { H1: [{ from: 0, to: 40, value: 'BAS' }] },
    });
    zoom(8);
    expect(layer.lod.active).toBe(false);
    expect(layer.mesh.visible).toBe(true);
    expect(layer.uniforms.uSelected.value).toBe(0);
    zoom(1);
    expect(layer.lines.visible).toBe(true);
    expect(segmentColour(layer.lines, 0).getHex()).toBe(new THREE.Color(NO_DATA_COLOR).getHex());
    expect(segmentColour(layer.lines, 2).getHexString()).toBe('52c2db');
    expect(layer.geometry.drawRange.count).toBe(layer.holes[0].indexCount);
    expect(layer.uniforms.uScreenRadius.value).toBe(layer.lines.material.linewidth / 2);
    zoom(8);
    expect(layer.uniforms.uScreenRadius.value).toBe(0);
    setSelectedDrillhole(ctx, null);
    zoom(1);
    expect(layer.uniforms.uScreenRadius.value).toBe(0);
    expect(layer.mesh.visible).toBe(false);
    setDrillholeFilter(ctx, ['H0']);
    zoom(1);
    expect(segmentColour(layer.lines, 2).getHexString()).not.toBe('52c2db');
    setDrillholeFilter(ctx, null);
    zoom(1);
    expect(segmentColour(layer.lines, 2).getHexString()).toBe('52c2db');
    clearDrillholes(ctx);
  });

  it('splits at survey bends and grade changes, including coincident boundaries', () => {
    const built = buildDrillholeTubeGeometry(holes);
    const layer = buildDrillholeColorLayer(built.holes, {
      mode: 'numeric', scaleMode: 'linear', depthTexels: 16,
      palette: ['#3a4a4a', '#80f0e8'],
      intervalsByHole: { H0: [
        { from: 0, to: 10, value: 0 },
        { from: 10, to: 25, value: 1 },
      ] },
    });
    const lines = buildDrillholeLines(built.holes, layer, { origin: built.origin });
    expect(Array.from(lines.userData.segmentToHole)).toEqual([0, 0, 0, 1, 1]);
    expect(lines.geometry.instanceCount).toBe(5);
    const at = (key, segment) => new THREE.Vector3()
      .fromBufferAttribute(lines.geometry.getAttribute(key), segment).add(built.origin).toArray();
    expect(at('instanceEnd', 0)).toEqual([0, 0, -10]);
    expect(at('instanceStart', 1)).toEqual([0, 0, -10]);
    expect(at('instanceEnd', 1)).toEqual([15, 0, -10]);
    expect(at('instanceEnd', 4)).toEqual([130, 0, -10]);
    expect(segmentColour(lines, 0).getHexString()).toBe('3a4a4a');
    expect(segmentColour(lines, 1).getHexString()).toBe('80f0e8');
    expect(segmentColour(lines, 2).getHex()).toBe(new THREE.Color(NO_DATA_COLOR).getHex());
  });
});
