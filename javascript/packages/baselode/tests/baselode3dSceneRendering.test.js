/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import Baselode3DScene from '../src/viz/baselode3dScene.js';
import { hudStateEqual } from '../src/viz/Baselode3DHud.jsx';

// A scene wired by hand instead of through init(), which needs WebGL: a real
// camera and scene graph with a renderer that only counts draws.
function makeScene(options = {}) {
  const scene = new Baselode3DScene({
    gizmo: false, environment: false, pivotIndicator: false, keyboard: false, ...options,
  });
  scene.scene = new THREE.Scene();
  scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
  scene.camera.position.set(10, 10, 10);
  scene.camera.lookAt(0, 0, 0);
  scene.renderer = { clear: vi.fn(), render: vi.fn() };
  scene.container = { clientHeight: 400 };
  return scene;
}

function drawCount(scene) {
  return scene.renderer.render.mock.calls.length;
}

describe('Baselode3DScene on-demand rendering', () => {
  it('draws the first frame, then stays idle until the idle refresh is due', () => {
    const scene = makeScene();
    expect(scene._tick(0, 0.016)).toBe(true);
    for (let t = 16; t < 250; t += 16) expect(scene._tick(t, 0.016)).toBe(false);
    expect(scene._tick(250, 0.016)).toBe(true);
    expect(drawCount(scene)).toBe(2);
  });

  it('never redraws an unchanged view when the idle refresh is disabled', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene._tick(0, 0.016);
    for (let t = 16; t < 10_000; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBe(1);
  });

  it('draws whenever the camera moves or its projection changes', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene._tick(0, 0.016);
    scene.camera.position.x += 0.01;
    expect(scene._tick(16, 0.016)).toBe(true);
    expect(scene._tick(32, 0.016)).toBe(false);
    scene.camera.lookAt(1, 0, 0);
    expect(scene._tick(48, 0.016)).toBe(true);
    scene.camera.fov = 40;
    scene.camera.updateProjectionMatrix();
    expect(scene._tick(64, 0.016)).toBe(true);
    scene.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
    scene.camera.copy(scene._renderedCamera);
    expect(scene._tick(80, 0.016)).toBe(true);
    expect(scene._tick(96, 0.016)).toBe(false);
  });

  it('ignores sub-pixel camera changes', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.controls = { target: new THREE.Vector3(412_345, 7_012_345, 0), update: () => false };
    scene.camera.position.set(412_345, 7_012_345 - 100, 100);
    scene.camera.lookAt(scene.controls.target);
    scene._tick(0, 0.016);
    // About 70 m of view height: noise and a 0.1 mm drift are invisible.
    scene.camera.position.y += 1e-9;
    scene.camera.quaternion.w += 1e-16;
    expect(scene._tick(16, 0.016)).toBe(false);
    scene.camera.position.y += 1e-4;
    expect(scene._tick(32, 0.016)).toBe(false);
    // A centimetre (about 0.13 px at 900 px) is drawn.
    scene.camera.position.y += 0.01;
    expect(scene._tick(48, 0.016)).toBe(true);
  });

  it('draws after any public method and after requestRender, but not after reads', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene._tick(0, 0.016);
    scene.setGroundGridVisible(false);
    expect(scene._tick(16, 0.016)).toBe(true);
    scene.getProjection();
    scene.getSelectedObject();
    expect(scene._tick(32, 0.016)).toBe(false);
    scene.requestRender();
    expect(scene._tick(48, 0.016)).toBe(true);
    expect(Baselode3DScene.prototype.setGroundGridVisible.name).toBe('setGroundGridVisible');
  });

  it('keeps drawing while a colour crossfade or gizmo turn runs', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene._tick(0, 0.016);
    expect(scene._shouldRender(16, false)).toBe(false);
    scene.drillholeLayer = { crossfade: { start: 0, duration: 100 } };
    expect(scene._shouldRender(16, false)).toBe(true);
    scene.drillholeLayer = { crossfade: null };
    scene.gizmo = { animating: true };
    expect(scene._shouldRender(32, false)).toBe(true);
    scene.gizmo.animating = false;
    expect(scene._shouldRender(48, false)).toBe(false);
  });

  it('draws until the orbit pivot marker has faded out after an interaction', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.controls = { target: new THREE.Vector3(), update: () => false };
    scene.anchors.pivot = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, opacity: 0 }));
    scene._lastInteractionMs = 0;
    const drawnAt = [];
    for (let t = 0; t <= 3_000; t += 16) {
      if (scene._tick(t, 0.016)) drawnAt.push(t);
    }
    // Fades in while the interaction lingers, fades out after it, then idles.
    expect(scene.anchors.pivot.material.opacity).toBe(0);
    expect(drawnAt.some((t) => t >= 450)).toBe(true);
    expect(drawnAt.at(-1)).toBeLessThan(2_000);
    expect(scene._tick(3_016, 0.016)).toBe(false);
  });

  it('draws every frame in continuous mode', () => {
    const scene = makeScene({ renderMode: 'continuous' });
    for (let t = 0; t < 160; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBe(10);
  });
});

describe('Baselode3DScene on-demand rendering edge cases', () => {
  it('keeps a render request raised while drawing for the next frame', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    let requests = 2;
    scene.renderer.render.mockImplementation(() => {
      if (requests > 0) { requests -= 1; scene.requestRender(); }
    });
    for (let t = 0; t < 160; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBe(3);
  });

  it('does not draw into a hidden viewport, and draws once it is shown', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.renderer.domElement = { width: 0, height: 0 };
    scene.camera.aspect = 0 / 0;
    scene.camera.updateProjectionMatrix();
    for (let t = 0; t < 160; t += 16) expect(scene._tick(t, 0.016)).toBe(false);
    scene.renderer.domElement = { width: 300, height: 200 };
    expect(scene._tick(160, 0.016)).toBe(true);
    // A NaN projection that stays NaN is not a camera change.
    expect(scene._tick(176, 0.016)).toBe(false);
  });

  it('draws any camera movement in walk mode', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.controls = { target: new THREE.Vector3(10_000, 0, 0), update: () => false };
    scene.controlMode = 'fly';
    scene._tick(0, 0.016);
    scene.camera.position.x += 1e-4;
    expect(scene._tick(16, 0.016)).toBe(true);
    scene.controlMode = 'orbit';
    scene.camera.position.x += 1e-4;
    expect(scene._tick(32, 0.016)).toBe(false);
  });

  it('draws when the orbit target moves without the camera moving', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.controls = { target: new THREE.Vector3(0, 0, 0), update: () => false };
    scene._tick(0, 0.016);
    expect(scene._tick(16, 0.016)).toBe(false);
    scene.controls.target.set(5, 5, 5);
    expect(scene._tick(32, 0.016)).toBe(true);
  });

  it('scales the movement tolerance to geometry nearer than the orbit target', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.camera.position.set(0, 0, 0);
    scene.camera.lookAt(0, 1000, 0);
    scene.controls = { target: new THREE.Vector3(0, 1000, 0), update: () => false };
    scene._tick(0, 0.016);
    // About 2 mm: invisible at the 1 km target, visible on a face 1 m away.
    scene.camera.position.x += 0.002;
    expect(scene._tick(16, 0.016)).toBe(false);
    scene.lastBounds = { minX: -5, maxX: 5, minY: 1, maxY: 2, minZ: -5, maxZ: 5 };
    expect(scene._tick(32, 0.016)).toBe(true);
  });

  it('counts terrain and raster overlays as foreground geometry', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.camera.position.set(0, 0, 0);
    scene.camera.lookAt(0, 1000, 0);
    scene.controls = { target: new THREE.Vector3(0, 1000, 0), update: () => false };
    scene._tick(0, 0.016);
    scene.camera.position.x += 0.002;
    expect(scene._tick(16, 0.016)).toBe(false);
    const raster = new THREE.Mesh(new THREE.PlaneGeometry(10, 10));
    raster.position.set(0, 1, 0);
    raster.updateMatrixWorld();
    scene.rasterOverlays.set('r', { id: 'r', mesh: raster });
    expect(scene._tick(32, 0.016)).toBe(true);
  });

  it('draws any rotation in walk mode', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.controlMode = 'fly';
    scene._tick(0, 0.016);
    scene.camera.rotateX(1e-6);
    expect(scene._tick(16, 0.016)).toBe(true);
  });

  it('draws when a section plane moves', async () => {
    const { SectionHelper } = await import('../src/viz/sectionSliceHelpers.js');
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    const helper = new SectionHelper(scene);
    helper.plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), -1);
    helper._setSectionViewPosition = () => {};
    scene._tick(0, 0.016);
    helper.setPosition(1.01);
    expect(helper.plane.constant).toBe(-1.01);
    expect(scene._tick(16, 0.016)).toBe(true);
  });
});

describe('HUD state comparison', () => {
  it('treats snapshots with equal values as equal', () => {
    const a = { azimuthDeg: 12, bounds: { minX: 0, maxX: 1 }, footprint: [{ x: 1, y: 2 }, null] };
    expect(hudStateEqual(a, structuredClone(a))).toBe(true);
    expect(hudStateEqual(a, { ...a, azimuthDeg: 13 })).toBe(false);
    expect(hudStateEqual(a, { ...a, footprint: [{ x: 1, y: 3 }, null] })).toBe(false);
    expect(hudStateEqual(null, a)).toBe(false);
    expect(hudStateEqual({ v: Number.NaN }, { v: Number.NaN })).toBe(true);
  });

  it('ignores floating-point noise in camera values but not visible changes', () => {
    const a = { camera: { x: 412_345.6, y: 7_012_345.6, z: 0.3 }, azimuthDeg: 45 };
    const noisy = { camera: { x: 412_345.6 + 6e-11, y: 7_012_345.6 - 1e-9, z: 0.3 + 1e-14 }, azimuthDeg: 45 + 1e-13 };
    expect(hudStateEqual(a, noisy)).toBe(true);
    expect(hudStateEqual(a, { ...a, camera: { ...a.camera, x: 412_345.65 } })).toBe(false);
    expect(hudStateEqual(a, { ...a, camera: { ...a.camera, z: 0.30001 } })).toBe(false);
  });

  it('updates when a small move crosses the displayed rounding', () => {
    const a = { target: { x: 0, y: 7_012_345.049, z: 0 } };
    const b = { target: { x: 0, y: 7_012_345.053, z: 0 } };
    expect(hudStateEqual(a, b)).toBe(false);
    // Matches the readout's locale rounding, not binary rounding.
    expect(hudStateEqual({ y: 7_012_345.349 }, { y: 7_012_345.35 })).toBe(false);
  });
});
