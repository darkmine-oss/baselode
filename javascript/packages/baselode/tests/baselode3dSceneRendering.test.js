/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import Baselode3DScene from '../src/viz/baselode3dScene.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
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
  it('draws the first frame, then stays idle', () => {
    const scene = makeScene();
    expect(scene._tick(0, 0.016)).toBe(true);
    for (let t = 16; t < 10_000; t += 16) expect(scene._tick(t, 0.016)).toBe(false);
    expect(drawCount(scene)).toBe(1);
  });

  it('redraws on the optional idle refresh', () => {
    const scene = makeScene({ idleRenderIntervalMs: 250 });
    expect(scene._tick(0, 0.016)).toBe(true);
    for (let t = 16; t < 250; t += 16) expect(scene._tick(t, 0.016)).toBe(false);
    expect(scene._tick(250, 0.016)).toBe(true);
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

  it('draws any real camera change, however small', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.controls = { target: new THREE.Vector3(412_345, 7_012_345, 0), update: () => false };
    scene.camera.position.set(412_345, 7_012_345 - 100, 100);
    scene.camera.lookAt(scene.controls.target);
    scene._tick(0, 0.016);
    scene.camera.position.y += 4e-6;
    expect(scene._tick(16, 0.016)).toBe(true);
    scene.controls.target.x += 4e-6;
    expect(scene._tick(32, 0.016)).toBe(true);
    expect(scene._tick(48, 0.016)).toBe(false);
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
  });

  it('draws when the orbit target moves without the camera moving', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.controls = { target: new THREE.Vector3(0, 0, 0), update: () => false };
    scene._tick(0, 0.016);
    expect(scene._tick(16, 0.016)).toBe(false);
    scene.controls.target.set(5, 5, 5);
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

// A scene with real OrbitControls (no DOM element, so no listeners).
function makeOrbitScene(position, target) {
  const scene = makeScene({ idleRenderIntervalMs: 0 });
  scene.camera.up.set(0, 0, 1);
  scene.camera.position.copy(position);
  scene.controls = new OrbitControls(scene.camera);
  scene.controls.target.copy(target);
  scene.controls.enableDamping = true;
  scene.controls.dampingFactor = 0.09;
  scene.controls.addEventListener('start', () => { scene._interacting = true; });
  scene.controls.addEventListener('end', () => { scene._interacting = false; });
  scene.controls.update();
  return scene;
}

describe('Baselode3DScene with OrbitControls', () => {
  it('stays idle on a settled top-down view far from the origin', () => {
    // A near-zero offset component: OrbitControls' round-off on re-deriving
    // the pose would look like movement if it were updated every frame.
    const scene = makeOrbitScene(new THREE.Vector3(0, 1e-3, 15_000), new THREE.Vector3(0, 0, 0));
    scene._tick(0, 0.016);
    for (let t = 16; t < 3_000; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBeLessThanOrEqual(2);
  });

  it('settles a damped orbit within a second, then stays idle', () => {
    const target = new THREE.Vector3(412_345, 7_012_345, 0);
    const scene = makeOrbitScene(new THREE.Vector3(412_345, 7_012_245, 100), target);
    scene._tick(0, 0.016);
    const controls = scene.controls;
    controls.dispatchEvent({ type: 'start' });
    controls._rotateLeft(0.05);
    controls.dispatchEvent({ type: 'end' });
    const azimuth = () => Math.atan2(scene.camera.position.y - target.y, scene.camera.position.x - target.x);
    const before = azimuth();
    let t = 16;
    let lastDraw = 0;
    for (; t < 5_000; t += 16) if (scene._tick(t, 0.016)) lastDraw = t;
    expect(lastDraw).toBeGreaterThan(0);
    expect(lastDraw).toBeLessThan(1_500);
    // The coast ends once decayed: about 0.1% of the turn is dropped.
    expect(Math.abs(Math.abs(azimuth() - before) - 0.05)).toBeLessThan(0.05 * 0.002);
  });

  it('applies a tiny keyboard pan at high zoom in full', () => {
    const target = new THREE.Vector3(412_345.01, 7_012_345, 0);
    const scene = makeOrbitScene(new THREE.Vector3(412_345, 7_012_345, 0), target);
    scene.camera.fov = 1;
    scene.camera.updateProjectionMatrix();
    scene._tick(0, 0.016);
    for (let t = 16; t < 500; t += 16) scene._tick(t, 0.016);
    const startX = scene.controls.target.x;
    const draws = drawCount(scene);
    scene.controls._panLeft(-4e-6, scene.camera.matrix);
    scene.controls.update();
    for (let t = 500; t < 2_000; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBeGreaterThan(draws);
    expect(scene.controls.target.distanceTo(new THREE.Vector3(startX, target.y, target.z))).toBeGreaterThan(3e-6);
  });
});

describe('Baselode3DScene with OrbitControls (programmatic and orthographic)', () => {
  it('finishes a small programmatic pan from a settled view', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -0.5, 0.01), new THREE.Vector3(0, 0, 0));
    scene.container = { clientHeight: 800 };
    scene.controls.domElement = { clientHeight: 800 }; // pan() reads its height
    for (let t = 0; t < 500; t += 16) scene._tick(t, 0.016);
    const start = scene.controls.target.clone();
    scene.pan(14, 0);
    for (let t = 500; t < 3_000; t += 16) scene._tick(t, 0.016);
    const panned = scene.controls.target.distanceTo(start);
    // OrbitControls pans by distance-to-target-scaled units; the full pan
    // is (14 / 800) of the view height at the target.
    const full = (2 * 0.5 * Math.tan((28 * Math.PI) / 360) * 14) / 800;
    expect(panned).toBeGreaterThan(full * 0.95);
  });

  it('applies a small programmatic turn that raises no change event', () => {
    const target = new THREE.Vector3(0, 0, 0);
    const scene = makeOrbitScene(new THREE.Vector3(0, -10, 0.5), target);
    for (let t = 0; t < 500; t += 16) scene._tick(t, 0.016);
    const azimuth = () => Math.atan2(scene.camera.position.y, scene.camera.position.x);
    const before = azimuth();
    scene.controls._rotateLeft(0.0005);
    for (let t = 500; t < 3_000; t += 16) scene._tick(t, 0.016);
    expect(Math.abs(azimuth() - before)).toBeGreaterThan(0.0005 * 0.998);
    const draws = drawCount(scene);
    for (let t = 3_000; t < 6_000; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBe(draws);
  });

  it('stays idle when OrbitControls round-off cycles at high zoom', () => {
    const target = new THREE.Vector3(412_345, 7_012_360, 0);
    const scene = makeOrbitScene(new THREE.Vector3(412_345, 7_012_359.9999, 0), target);
    scene.container = { clientHeight: 1440 };
    for (let t = 0; t < 500; t += 16) scene._tick(t, 0.016);
    const draws = drawCount(scene);
    for (let t = 500; t < 30_000; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBe(draws);
  });

  it('applies a turn near the top-down pole in full', () => {
    const target = new THREE.Vector3(412_345, 7_012_345, 0);
    const scene = makeOrbitScene(new THREE.Vector3(412_345, 7_012_345 - 1e-3, 3_000), target);
    scene.container = { clientHeight: 800 };
    for (let t = 0; t < 500; t += 16) scene._tick(t, 0.016);
    const heading = () => {
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(scene.camera.quaternion);
      return Math.atan2(up.y, up.x);
    };
    const before = heading();
    const turn = (0.405 * Math.PI) / 180;
    scene.controls._rotateLeft(turn);
    for (let t = 500; t < 4_000; t += 16) scene._tick(t, 0.016);
    expect(Math.abs(heading() - before)).toBeGreaterThan(turn * 0.99);
  });

  it('applies a pan in full however near the foreground is', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -1_000, 1), new THREE.Vector3(0, 0, 0));
    scene.container = { clientHeight: 800 };
    scene.controls.domElement = { clientHeight: 800 };
    for (let t = 0; t < 500; t += 16) scene._tick(t, 0.016);
    const start = scene.controls.target.clone();
    scene.pan(2, 0);
    for (let t = 500; t < 4_000; t += 16) scene._tick(t, 0.016);
    const full = (2 * 1_000 * Math.tan((28 * Math.PI) / 360) * 2) / 800;
    expect(scene.controls.target.distanceTo(start)).toBeGreaterThan(full * 0.99);
  });

  it('keeps automatic rotation going', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -10, 2), new THREE.Vector3(0, 0, 0));
    scene.controls.autoRotate = true;
    scene.controls.autoRotateSpeed = 0.01;
    const azimuth = () => Math.atan2(scene.camera.position.y, scene.camera.position.x);
    const before = azimuth();
    for (let t = 0; t < 600 * 16; t += 16) scene._tick(t, 0.016);
    expect(Math.abs(azimuth() - before)).toBeGreaterThan(0.005);
  });

  it('stays idle on an orthographic view near the pole with large contents', () => {
    const target = new THREE.Vector3(412_345, 7_012_345, 0);
    const scene = makeOrbitScene(new THREE.Vector3(412_345.0003, 7_012_345 - 0.0007, 100), target);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1e5);
    ortho.up.set(0, 0, 1);
    ortho.position.copy(scene.camera.position);
    scene.camera = ortho;
    scene.controls.object = ortho;
    scene.controls.update();
    scene.container = { clientHeight: 1000 };
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2_000, 2_000));
    plane.position.copy(target);
    scene.scene.add(plane);
    for (let t = 0; t < 500; t += 16) scene._tick(t, 0.016);
    const draws = drawCount(scene);
    for (let t = 500; t < 50_000; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBe(draws);
  });

  it('keeps the camera world matrix at the drawn pose', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -1e-3, 5_000), new THREE.Vector3(412_345, 7_012_345, 0));
    for (let t = 0; t < 500; t += 16) scene._tick(t, 0.016);
    const drawn = scene.camera.matrixWorld.clone();
    for (let t = 500; t < 1_000; t += 16) scene._tick(t, 0.016);
    expect(scene.camera.matrixWorld.equals(drawn)).toBe(true);
  });

  it('ends an orthographic coast without jumping far geometry', () => {
    const target = new THREE.Vector3(0, 0, 0);
    const scene = makeOrbitScene(new THREE.Vector3(0, -1, 100), target);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1e5);
    ortho.up.set(0, 0, 1);
    ortho.position.copy(scene.camera.position);
    scene.camera = ortho;
    scene.controls.object = ortho;
    scene.controls.update();
    scene.container = { clientHeight: 1000 };
    // Geometry 1,000 m behind the pivot.
    const far = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    far.position.set(0, 0, -1_000);
    scene.scene.add(far);
    scene.requestRender();
    for (let t = 0; t < 200; t += 16) scene._tick(t, 0.016);
    const project = () => far.position.clone().project(ortho).x * 500;
    scene.controls.dispatchEvent({ type: 'start' });
    scene.controls._rotateLeft(0.002);
    scene.controls.dispatchEvent({ type: 'end' });
    let previous = project();
    let previousStep = Infinity;
    for (let t = 200; t < 8_000; t += 16) {
      scene._tick(t, 0.016);
      ortho.updateMatrixWorld();
      const x = project();
      const step = Math.abs(x - previous);
      expect(step).toBeLessThanOrEqual(previousStep + 1e-6);
      if (step > 0) previousStep = step;
      previous = x;
    }
  });

  it('stays idle on a settled orthographic view at high zoom', () => {
    const scene = makeOrbitScene(new THREE.Vector3(412_345, 7_012_345 - 1, 5_000), new THREE.Vector3(412_345, 7_012_345, 0));
    const ortho = new THREE.OrthographicCamera(-500, 500, 500, -500, 0.1, 1e6);
    ortho.up.set(0, 0, 1);
    ortho.position.copy(scene.camera.position);
    ortho.zoom = 500;
    ortho.updateProjectionMatrix();
    scene.camera = ortho;
    scene.controls.object = ortho;
    scene.container = { clientHeight: 1000 };
    scene.controls.update();
    for (let t = 0; t < 500; t += 16) scene._tick(t, 0.016);
    const draws = drawCount(scene);
    for (let t = 500; t < 5_000; t += 16) scene._tick(t, 0.016);
    expect(drawCount(scene)).toBe(draws);
  });

  it('draws a camera changed while drawing on the next frame', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    let moveOnce = true;
    scene.renderer.render = vi.fn(() => {
      if (moveOnce) { moveOnce = false; scene.camera.position.x += 1; }
    });
    expect(scene._tick(0, 0.016)).toBe(true);
    expect(scene._tick(16, 0.016)).toBe(true);
    expect(scene._tick(32, 0.016)).toBe(false);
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

  it('compares numbers exactly', () => {
    const a = { camera: { x: 412_345.6, y: 7_012_345.6, z: 0.3 } };
    expect(hudStateEqual(a, { camera: { ...a.camera, y: 7_012_345.6 + 1e-9 } })).toBe(false);
    expect(hudStateEqual(a, { camera: { ...a.camera } })).toBe(true);
  });

  it('updates when a small move crosses the displayed rounding', () => {
    const a = { target: { x: 0, y: 7_012_345.049, z: 0 } };
    const b = { target: { x: 0, y: 7_012_345.053, z: 0 } };
    expect(hudStateEqual(a, b)).toBe(false);
    // Matches the readout's locale rounding, not binary rounding.
    expect(hudStateEqual({ y: 7_012_345.349 }, { y: 7_012_345.35 })).toBe(false);
  });

  it('updates for millimetre moves at large coordinates (minimap scale)', () => {
    expect(hudStateEqual({ target: { y: 7_012_345.0 } }, { target: { y: 7_012_345.006 } })).toBe(false);
  });
});
