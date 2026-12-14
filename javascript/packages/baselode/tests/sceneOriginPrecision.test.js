/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Layers at projected coordinates (northings of several million metres) keep
// sub-millimetre precision: float32 vertex data stays small and relative to a
// local origin carried by the mesh, as drillholes already do.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import { createTerrainSurface } from '../src/viz/terrainScene.js';
import { setBlocks } from '../src/viz/blockModelScene.js';
import { IDWVolumeRenderer } from '../src/renderers/IDWVolumeRenderer.js';

// float32 spacing at 7e6 is 0.5 m; these coordinates are not representable.
const E = 512345.678;
const N = 7012345.678;

function maxAbs(attribute) {
  let m = 0;
  for (const v of attribute.array) m = Math.max(m, Math.abs(v));
  return m;
}

function worldVertex(mesh, i) {
  return new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), i).applyMatrix4(mesh.matrixWorld);
}

describe('scene origin precision', () => {
  it('terrain stores vertices relative to its bounds centre', () => {
    const width = 11, height = 9;
    const elevations = Array.from({ length: width * height }, (_, i) => 400 + (i % 5));
    const bounds = { minX: E, minY: N, maxX: E + 100, maxY: N + 80 };
    const { mesh } = createTerrainSurface({ grid: { width, height, elevations }, bounds });
    expect(maxAbs(mesh.geometry.getAttribute('position'))).toBeLessThan(500);
    expect(mesh.position.x).toBe(E + 50);
    expect(mesh.position.y).toBe(N + 40);
    // The north-west corner lands exactly where it should, to well under a millimetre.
    const nw = worldVertex(mesh, 0);
    expect(Math.abs(nw.x - E)).toBeLessThan(1e-3);
    expect(Math.abs(nw.y - (N + 80))).toBeLessThan(1e-3);
    expect(nw.z).toBe(400);
    // Picking returns world-space points on the surface.
    const ray = new THREE.Raycaster(new THREE.Vector3(E + 30.25, N + 20.5, 2000), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(mesh, false)[0];
    expect(hit).toBeTruthy();
    expect(Math.abs(hit.point.x - (E + 30.25))).toBeLessThan(1e-3);
    expect(Math.abs(hit.point.y - (N + 20.5))).toBeLessThan(1e-3);
  });

  it('blocks without autoCenter keep their projected positions exactly', () => {
    const rows = [];
    for (let i = 0; i < 4; i += 1) for (let j = 0; j < 3; j += 1) {
      rows.push({ x: E + i * 10, y: N + j * 10, z: 300, dx: 10, dy: 10, dz: 10, grade: i + j });
    }
    const sceneCtx = { scene: new THREE.Scene(), blocks: [], drillMeshes: [], structuralMeshes: [], selectables: [] };
    setBlocks(sceneCtx, rows, 'grade', { type: 'numeric', min: 0, max: 5 }, { autoCenter: false });
    const mesh = sceneCtx.blocks[0];
    expect(maxAbs(mesh.geometry.getAttribute('position'))).toBeLessThan(100);
    // Every vertex sits on a block face at the exact projected coordinate.
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const v = worldVertex(mesh, i);
      const fx = (v.x - (E - 5)) / 10, fy = (v.y - (N - 5)) / 10;
      expect(Math.abs(fx - Math.round(fx)) * 10).toBeLessThan(1e-3);
      expect(Math.abs(fy - Math.round(fy)) * 10).toBeLessThan(1e-3);
    }
    // A click returns the block under it.
    const ray = new THREE.Raycaster(new THREE.Vector3(E + 20.4, N + 10.3, 1000), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(mesh, false)[0];
    expect(mesh.userData._quadToBlock[Math.floor(hit.faceIndex / 2)]).toMatchObject({ x: E + 20, y: N + 10 });
    expect(Math.abs(hit.point.z - 305)).toBeLessThan(1e-6);
  });

  it('auto-centred blocks are placed as before', () => {
    const rows = [{ x: 100, y: 200, z: 0, dx: 10, dy: 10, dz: 10, grade: 1 }, { x: 110, y: 200, z: 0, dx: 10, dy: 10, dz: 10, grade: 2 }];
    const sceneCtx = { scene: new THREE.Scene(), blocks: [], drillMeshes: [], structuralMeshes: [], selectables: [] };
    setBlocks(sceneCtx, rows, 'grade', { type: 'numeric', min: 0, max: 2 });
    const box = new THREE.Box3().setFromObject(sceneCtx.blocks[0]);
    expect(box.min.toArray()).toEqual([-10, -5, -5]);
    expect(box.max.toArray()).toEqual([10, 5, 5]);
  });

  it('the IDW volume gets its camera and depth transform in box-local space', () => {
    const volume = new IDWVolumeRenderer();
    const n = 4;
    volume.setGrid({
      dims: [n, n, n],
      values: new Float32Array(n * n * n).fill(1),
      nodataMask: new Uint8Array(n * n * n),
      bounds: { min: [E, N, 200], size: [1000, 800, 300] },
    });
    const camera = new THREE.PerspectiveCamera(50, 1.5, 1, 1e5);
    camera.position.set(E + 1500.25, N - 900.75, 2200);
    camera.up.set(0, 0, 1);
    camera.lookAt(E + 500, N + 400, 350);
    camera.updateMatrixWorld();
    volume.object3D.onBeforeRender({}, new THREE.Scene(), camera);
    const u = volume._material.uniforms;
    // Camera in box-local units, computed in double precision.
    expect(u.uCameraLocal.value.x).toBeCloseTo(1500.25 / 1000, 9);
    expect(u.uCameraLocal.value.y).toBeCloseTo(-900.75 / 800, 9);
    expect(u.uCameraLocal.value.z).toBeCloseTo(2000 / 300, 9);
    // Box-local → clip agrees with world → clip on the box's far corner.
    const viaLocal = new THREE.Vector4(1, 1, 1, 1).applyMatrix4(u.uLocalToClip.value);
    const world = new THREE.Vector4(E + 1000, N + 800, 500, 1)
      .applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    expect(viaLocal.z / viaLocal.w).toBeCloseTo(world.z / world.w, 9);
    expect(viaLocal.x / viaLocal.w).toBeCloseTo(world.x / world.w, 9);
    // The shader no longer subtracts world-scale float32 values.
    const { fragmentShader } = volume._material;
    expect(fragmentShader).toContain('vec3 camLocal = uCameraLocal;');
    expect(fragmentShader).toContain('uLocalToClip * vec4(firstHitPos, 1.0)');
    expect(fragmentShader).not.toContain('cameraPosition - uWorldMin');
  });
});
