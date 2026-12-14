/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { setBlocks } from '../src/viz/blockModelScene.js';
import { ignoreSceneEnvironment } from '../src/viz/ignoreSceneEnvironment.js';

function compiledFragment(material) {
  const shader = { fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
  material.onBeforeCompile(shader);
  return shader.fragmentShader;
}

describe('ignoreSceneEnvironment', () => {
  it('compiles the material without the image-based lighting step', () => {
    expect(THREE.ShaderLib.lambert.fragmentShader).toContain('#include <lights_fragment_maps>');
    const material = ignoreSceneEnvironment(new THREE.MeshLambertMaterial());
    const fragment = compiledFragment(material);
    expect(fragment).not.toContain('#include <lights_fragment_maps>');
    expect(fragment).toContain('#include <lights_fragment_end>');
  });

  it('gives the modified program its own cache key', () => {
    const material = ignoreSceneEnvironment(new THREE.MeshLambertMaterial());
    expect(material.customProgramCacheKey()).not.toBe(new THREE.MeshLambertMaterial().customProgramCacheKey());
  });

  it('applies to merged block meshes', () => {
    const rows = [{ x: 0, y: 0, z: 0, dx: 10, dy: 10, dz: 10, grade: 1 }];
    const sceneCtx = { scene: new THREE.Scene(), blocks: [], drillMeshes: [], structuralMeshes: [], selectables: [] };
    setBlocks(sceneCtx, rows, 'grade', { type: 'numeric', min: 0, max: 2 });
    expect(compiledFragment(sceneCtx.blocks[0].material)).not.toContain('#include <lights_fragment_maps>');
  });
});
