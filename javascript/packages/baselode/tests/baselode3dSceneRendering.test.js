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
  scene.container = { clientWidth: 400, clientHeight: 400 };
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

// A scene with real OrbitControls (no DOM element, so no listeners),
// configured as init() does.
function makeOrbitScene(position, target) {
  const scene = makeScene({ idleRenderIntervalMs: 0 });
  scene.camera.up.set(0, 0, 1);
  scene.camera.position.copy(position);
  scene.controls = new OrbitControls(scene.camera);
  scene.controls.target.copy(target);
  scene.controls.enableDamping = false;
  scene.controls.addEventListener('start', () => { scene._interacting = true; });
  scene.controls.addEventListener('end', () => { scene._interacting = false; });
  scene.controls.update();
  return scene;
}

// The change listener init() registers first on the controls.
function addInitChangeListener(scene) {
  scene.controls.addEventListener('change', () => {
    if (!scene._updatingControls) return;
    // Same as init(): snapshot through the scene's own listener logic.
    scene._recordStateAtChange();
  });
}

function idleDraws(scene, from, to) {
  const before = drawCount(scene);
  for (let t = from; t < to; t += 16) scene._tick(t, 0.016);
  return drawCount(scene) - before;
}

function makeOrthographic(scene, halfHeight, zoom = 1) {
  const ortho = new THREE.OrthographicCamera(-halfHeight, halfHeight, halfHeight, -halfHeight, 0.1, 1e6);
  ortho.up.set(0, 0, 1);
  ortho.position.copy(scene.camera.position);
  ortho.zoom = zoom;
  ortho.updateProjectionMatrix();
  scene.camera = ortho;
  scene.controls.object = ortho;
  scene.controls.update();
  return ortho;
}

describe('Baselode3DScene with OrbitControls', () => {
  it.each([
    ['top-down, far from the origin', [0, 1e-3, 15_000], [0, 0, 0]],
    ['near the pole after a view restore', [1, 1, 1_000], [0, 0, 0]],
    ['at high zoom with projected coordinates', [412_345, 7_012_359.9999, 0], [412_345, 7_012_360, 0]],
  ])('stays idle on a settled view %s', (_name, position, target) => {
    const scene = makeOrbitScene(new THREE.Vector3(...position), new THREE.Vector3(...target));
    scene._tick(0, 0.016);
    expect(idleDraws(scene, 16, 30_000)).toBeLessThanOrEqual(1);
  });

  it('stays idle on settled orthographic views near the pole and at high zoom', () => {
    const target = new THREE.Vector3(412_345, 7_012_345, 0);
    const scene = makeOrbitScene(new THREE.Vector3(412_345.0003, 7_012_345 - 0.0007, 100), target);
    makeOrthographic(scene, 1, 500);
    scene._tick(0, 0.016);
    expect(idleDraws(scene, 16, 30_000)).toBeLessThanOrEqual(1);
  });

  it('applies a turn in full at once, then stays idle', () => {
    const target = new THREE.Vector3(412_345, 7_012_345, 0);
    const scene = makeOrbitScene(new THREE.Vector3(412_345, 7_012_245, 100), target);
    scene._tick(0, 0.016);
    const azimuth = () => Math.atan2(scene.camera.position.y - target.y, scene.camera.position.x - target.x);
    const before = azimuth();
    scene.controls.rotateLeft(0.05);
    expect(scene._tick(16, 0.016)).toBe(true);
    expect(Math.abs(Math.abs(azimuth() - before) - 0.05)).toBeLessThan(1e-9);
    expect(idleDraws(scene, 32, 5_000)).toBeLessThanOrEqual(1);
  });

  it('applies small turns at short radius and near the pole in full', () => {
    const target = new THREE.Vector3(412_345, 7_012_345, 0);
    const near = makeOrbitScene(new THREE.Vector3(412_345, 7_012_345 - 1e-4, 0), target);
    near._tick(0, 0.016);
    const before = near.controls.getAzimuthalAngle();
    near.controls.rotateLeft(0.004);
    near._tick(16, 0.016);
    expect(Math.abs(near.controls.getAzimuthalAngle() - before)).toBeGreaterThan(0.004 * 0.999);

    const pole = makeOrbitScene(new THREE.Vector3(412_345, 7_012_345 - 1e-3, 3_000), target);
    pole._tick(0, 0.016);
    const heading = () => {
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(pole.camera.quaternion);
      return Math.atan2(up.y, up.x);
    };
    const start = heading();
    const turn = (0.405 * Math.PI) / 180;
    pole.controls.rotateLeft(turn);
    pole._tick(16, 0.016);
    expect(Math.abs(heading() - start)).toBeGreaterThan(turn * 0.999);
  });

  it('applies keyboard-sized and programmatic pans in full', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -1_000, 1), new THREE.Vector3(0, 0, 0));
    scene.container = { clientHeight: 800 };
    scene.controls.domElement = { clientHeight: 800 }; // pan() reads its height
    scene._tick(0, 0.016);
    const start = scene.controls.target.clone();
    scene.pan(2, 0);
    expect(scene._tick(16, 0.016)).toBe(true);
    const full = (2 * 1_000 * Math.tan((28 * Math.PI) / 360) * 2) / 800;
    expect(scene.controls.target.distanceTo(start) / full).toBeCloseTo(1, 5);
    expect(idleDraws(scene, 32, 2_000)).toBeLessThanOrEqual(1);
  });

  it('re-aims the camera when the target is moved directly', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -10, 2), new THREE.Vector3(0, 0, 0));
    scene._tick(0, 0.016);
    scene.controls.target.set(1, 0, 0);
    expect(scene._tick(16, 0.016)).toBe(true);
    const forward = new THREE.Vector3();
    scene.camera.getWorldDirection(forward);
    const toTarget = scene.controls.target.clone().sub(scene.camera.position).normalize();
    expect(forward.dot(toTarget)).toBeGreaterThan(1 - 1e-9);
  });

  it('keeps automatic rotation going, also after a manual turn', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -10, 2), new THREE.Vector3(0, 0, 0));
    scene.controls.autoRotate = true;
    scene.controls.autoRotateSpeed = 0.01;
    scene.controls.rotateLeft(0.4);
    const before = scene.controls.getAzimuthalAngle();
    const draws = idleDraws(scene, 0, 600 * 16);
    expect(draws).toBeGreaterThan(500);
    expect(Math.abs(scene.controls.getAzimuthalAngle() - before)).toBeGreaterThan(0.005);
  });

  it('starts a new press from the displayed pose', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -10, 2), new THREE.Vector3(0, 0, 0));
    scene.controls.rotateLeft(0.4);
    idleDraws(scene, 0, 500);
    const pose = scene.camera.position.clone();
    scene.controls.dispatchEvent({ type: 'start' });
    idleDraws(scene, 500, 1_000);
    expect(scene.camera.position.equals(pose)).toBe(true);
  });

  it('applies changed orbit limits on the next requested frame', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    idleDraws(scene, 0, 500);
    scene.controls.maxDistance = 10;
    scene.requestRender();
    expect(scene._tick(500, 0.016)).toBe(true);
    expect(scene.controls.getDistance()).toBeCloseTo(10, 9);
    expect(idleDraws(scene, 516, 2_000)).toBeLessThanOrEqual(1);
  });

  it('stays idle after an orbit limit clamps a settled camera', () => {
    const scene = makeOrbitScene(new THREE.Vector3(1, 1, 1), new THREE.Vector3(0, 0, 0));
    addInitChangeListener(scene);
    idleDraws(scene, 0, 500);
    scene.controls.minDistance = 10;
    scene.requestRender();
    idleDraws(scene, 500, 1_000);
    expect(idleDraws(scene, 1_000, 50_000)).toBe(0);
  });

  it('stays idle when a change listener requests a redraw on every change', () => {
    const scene = makeOrbitScene(new THREE.Vector3(1, 1, 1), new THREE.Vector3(0, 0, 0));
    addInitChangeListener(scene);
    scene.controls.addEventListener('change', () => scene.requestRender());
    idleDraws(scene, 0, 500);
    scene.controls.minDistance = 10;
    scene.requestRender();
    idleDraws(scene, 500, 1_000);
    expect(idleDraws(scene, 1_000, 30_000)).toBe(0);
  });

  it('applies a limit lowered by a change listener', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    addInitChangeListener(scene);
    idleDraws(scene, 0, 500);
    const lower = () => {
      scene.controls.removeEventListener('change', lower);
      scene.controls.maxDistance = 10;
      scene.requestRender();
    };
    scene.controls.addEventListener('change', lower);
    scene.controls.maxDistance = 25;
    scene.requestRender();
    idleDraws(scene, 500, 1_000);
    expect(scene.controls.getDistance()).toBeCloseTo(10, 9);
  });

  it('applies zoom limits after a change listener zooms the camera', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    makeOrthographic(scene, 10);
    addInitChangeListener(scene);
    idleDraws(scene, 0, 500);
    const zoom = () => {
      scene.controls.removeEventListener('change', zoom);
      scene.camera.zoom = 8;
      scene.camera.updateProjectionMatrix();
    };
    scene.controls.addEventListener('change', zoom);
    scene.controls.maxZoom = 2;
    scene.controls.target.x += 1; // the update re-aims, raising change
    scene.requestRender();
    idleDraws(scene, 500, 1_000);
    expect(scene.camera.zoom).toBe(2);
  });

  it('applies the target radius when a change listener moves the cursor', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    addInitChangeListener(scene);
    idleDraws(scene, 0, 500);
    scene.controls.maxTargetRadius = 5;
    const moveCursor = () => {
      scene.controls.removeEventListener('change', moveCursor);
      scene.controls.cursor.set(100, 0, 0);
      scene.requestRender();
    };
    scene.controls.addEventListener('change', moveCursor);
    scene.controls.target.x += 1;
    scene.requestRender();
    idleDraws(scene, 500, 1_000);
    expect(scene.controls.target.distanceTo(scene.controls.cursor)).toBeLessThanOrEqual(5 + 1e-9);
  });

  it('re-orients the camera when a change listener changes its up vector', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    addInitChangeListener(scene);
    idleDraws(scene, 0, 500);
    const tilt = () => {
      scene.controls.removeEventListener('change', tilt);
      scene.camera.up.set(1, 0, 0);
      scene.requestRender();
    };
    scene.controls.addEventListener('change', tilt);
    scene.controls.maxDistance = 25;
    scene.requestRender();
    idleDraws(scene, 500, 1_000);
    const expected = new THREE.Object3D();
    expected.up.set(1, 0, 0);
    expected.position.copy(scene.camera.position);
    expected.lookAt(scene.controls.target);
    // A camera looks down its -Z axis; Object3D.lookAt points +Z instead.
    expected.rotateY(Math.PI);
    expect(Math.abs(expected.quaternion.dot(scene.camera.quaternion))).toBeGreaterThan(1 - 1e-9);
  });

  it('re-aims the camera when a change listener moves the target', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    addInitChangeListener(scene);
    idleDraws(scene, 0, 500);
    const moveTarget = () => {
      scene.controls.removeEventListener('change', moveTarget);
      scene.controls.target.set(5, 0, 0);
    };
    scene.controls.addEventListener('change', moveTarget);
    scene.controls.maxDistance = 25;
    scene.requestRender();
    idleDraws(scene, 500, 1_000);
    const forward = new THREE.Vector3();
    scene.camera.getWorldDirection(forward);
    const toTarget = scene.controls.target.clone().sub(scene.camera.position).normalize();
    expect(forward.dot(toTarget)).toBeGreaterThan(1 - 1e-9);
  });

  it('re-applies the controls when a change listener moves the camera', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    addInitChangeListener(scene);
    idleDraws(scene, 0, 500);
    const moveCamera = () => {
      scene.controls.removeEventListener('change', moveCamera);
      scene.camera.position.x += 10;
    };
    scene.controls.addEventListener('change', moveCamera);
    scene.controls.maxDistance = 25;
    scene.requestRender();
    idleDraws(scene, 500, 1_000);
    expect(scene.controls.getDistance()).toBeLessThanOrEqual(25 + 1e-9);
    const forward = new THREE.Vector3();
    scene.camera.getWorldDirection(forward);
    const toTarget = scene.controls.target.clone().sub(scene.camera.position).normalize();
    expect(forward.dot(toTarget)).toBeGreaterThan(1 - 1e-9);
  });

  it('applies motion held by damping when damping is turned off', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    scene.controls.enableDamping = true;
    idleDraws(scene, 0, 100);
    scene.controls.rotateLeft(0.5);
    scene._tick(100, 0.016);
    scene.controls.enableDamping = false;
    scene._tick(116, 0.016);
    const settled = scene.camera.position.clone();
    scene.setBackground?.('#000000');
    idleDraws(scene, 132, 1_000);
    expect(scene.camera.position.distanceTo(settled)).toBeLessThan(1e-9); // no held motion jumps in
  });

  it('applies zoom limits to a replacement camera', async () => {
    const { replaceActiveCamera } = await import('../src/viz/baselode3dCameraControls.js');
    const scene = makeOrbitScene(new THREE.Vector3(0, -50, 13), new THREE.Vector3(0, 0, 0));
    idleDraws(scene, 0, 500);
    scene.controls.maxZoom = 2;
    const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 1000);
    ortho.up.set(0, 0, 1);
    ortho.position.copy(scene.camera.position);
    ortho.quaternion.copy(scene.camera.quaternion);
    ortho.zoom = 8;
    ortho.updateProjectionMatrix();
    replaceActiveCamera(scene, ortho);
    scene._tick(500, 0.016);
    expect(scene.camera.zoom).toBe(2);
  });

  it('keeps the camera world matrix at the drawn pose', () => {
    const scene = makeOrbitScene(new THREE.Vector3(0, -1e-3, 5_000), new THREE.Vector3(412_345, 7_012_345, 0));
    idleDraws(scene, 0, 500);
    const drawn = scene.camera.matrixWorld.clone();
    idleDraws(scene, 500, 1_000);
    expect(scene.camera.matrixWorld.equals(drawn)).toBe(true);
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

describe('hidden viewport', () => {
  it('keeps changes made while hidden pending until shown', () => {
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene._tick(0, 0.016);
    scene.container = { clientWidth: 0, clientHeight: 0 }; // display: none
    scene.requestRender();
    expect(scene._tick(16, 0.016)).toBe(false);
    expect(scene._tick(32, 0.016)).toBe(false);
    scene.container = { clientWidth: 400, clientHeight: 400 };
    expect(scene._tick(48, 0.016)).toBe(true);
    expect(scene._tick(64, 0.016)).toBe(false);
  });
});

describe('raster overlay textures', () => {
  async function overlayScene() {
    const { addRasterOverlay, removeRasterOverlay } = await import('../src/viz/rasterOverlayScene.js');
    const scene = makeScene({ idleRenderIntervalMs: 0 });
    scene.rasterOverlays = new Map();
    const add = (id, texture) => addRasterOverlay(scene, {
      id, mesh: new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture })),
    });
    return { scene, add, remove: (id) => removeRasterOverlay(scene, id) };
  }

  it('draws when an overlay texture finishes loading', async () => {
    const { scene, add } = await overlayScene();
    const texture = new THREE.Texture();
    add('r', texture);
    scene._tick(0, 0.016);
    expect(scene._tick(16, 0.016)).toBe(false);
    texture.needsUpdate = true; // as TextureLoader does when the image arrives
    expect(scene._tick(32, 0.016)).toBe(true);
    expect(scene._tick(48, 0.016)).toBe(false);
  });

  it('follows a texture shared by two overlays, and a replaced map', async () => {
    const { scene, add, remove } = await overlayScene();
    const texture = new THREE.Texture();
    add('a', texture);
    add('b', texture);
    scene._tick(0, 0.016);
    remove('a');
    scene._tick(16, 0.016);
    texture.needsUpdate = true;
    expect(scene._tick(32, 0.016)).toBe(true);
    const replacement = new THREE.Texture();
    scene.rasterOverlays.get('b').mesh.material.map = replacement;
    expect(scene._tick(48, 0.016)).toBe(true);
    texture.needsUpdate = true; // the old map no longer matters
    expect(scene._tick(64, 0.016)).toBe(false);
  });

  it('draws when the image of a cloned texture arrives', async () => {
    const { scene, add } = await overlayScene();
    const original = new THREE.Texture();
    add('r', original.clone());
    scene._tick(0, 0.016);
    original.needsUpdate = true; // the loader updates the original and its shared source
    expect(scene._tick(16, 0.016)).toBe(true);
  });

  it('draws when an image element finishes loading after its upload was requested', async () => {
    const { scene, add } = await overlayScene();
    const image = { complete: false, width: 1, height: 1 };
    const texture = new THREE.Texture(image);
    texture.needsUpdate = true;
    add('r', texture);
    scene._tick(0, 0.016);
    expect(scene._tick(16, 0.016)).toBe(false);
    image.complete = true;
    expect(scene._tick(32, 0.016)).toBe(true);
  });

  it('draws when an image is assigned to a texture already marked for upload', async () => {
    const { scene, add } = await overlayScene();
    const texture = new THREE.Texture();
    texture.needsUpdate = true;
    add('r', texture);
    scene._tick(0, 0.016);
    expect(scene._tick(16, 0.016)).toBe(false);
    texture.image = { complete: true, width: 1, height: 1 };
    expect(scene._tick(32, 0.016)).toBe(true);
  });

  it('draws a video overlay while it plays, and not while paused', async () => {
    const { scene, add } = await overlayScene();
    const video = { readyState: 0, paused: true, ended: false, currentTime: 0, HAVE_CURRENT_DATA: 2, addEventListener() {}, removeEventListener() {} };
    const texture = new THREE.VideoTexture(video);
    add('v', texture);
    scene._tick(0, 0.016);
    expect(scene._tick(16, 0.016)).toBe(false);
    video.readyState = 4;
    video.paused = false;
    expect(scene._tick(32, 0.016)).toBe(true);
    expect(scene._tick(48, 0.016)).toBe(true);
    video.paused = true;
    video.currentTime = 2;
    // Without requestVideoFrameCallback three.js marks a ready video texture
    // for upload whenever it draws it.
    scene.renderer.render.mockImplementation(() => { texture.needsUpdate = true; });
    scene._tick(64, 0.016);
    expect(scene._tick(80, 0.016)).toBe(false);
    video.currentTime = 5; // a seek while paused
    expect(scene._tick(96, 0.016)).toBe(true);
    expect(scene._tick(112, 0.016)).toBe(false);
  });

  it('draws a frame set by an after-render callback', async () => {
    const { scene, add } = await overlayScene();
    const texture = new THREE.VideoFrameTexture();
    add('f', texture);
    scene._tick(0, 0.016);
    scene.renderer.render.mockImplementationOnce(() => {
      texture.setFrame({ codedWidth: 1, codedHeight: 1, close() {} });
    });
    scene.requestRender();
    scene._tick(16, 0.016);
    expect(scene._tick(32, 0.016)).toBe(true);
  });

  it('draws a frame set on a VideoFrameTexture', async () => {
    const { scene, add } = await overlayScene();
    const texture = new THREE.VideoFrameTexture();
    add('f', texture);
    scene._tick(0, 0.016);
    expect(scene._tick(16, 0.016)).toBe(false);
    texture.setFrame({ codedWidth: 1, codedHeight: 1, close() {} });
    expect(scene._tick(32, 0.016)).toBe(true);
  });

  it('ignores texture updates of a hidden overlay', async () => {
    const { scene, add } = await overlayScene();
    const texture = new THREE.Texture();
    add('r', texture);
    scene._tick(0, 0.016);
    scene.rasterOverlays.get('r').mesh.visible = false;
    texture.needsUpdate = true;
    expect(scene._tick(16, 0.016)).toBe(false);
  });

  it('keeps no reference to overlay textures', async () => {
    const { scene, add, remove } = await overlayScene();
    const texture = new THREE.Texture();
    add('r', texture);
    scene._tick(0, 0.016);
    remove('r');
    const held = [...scene._overlayTextureVersions.values()].some((entry) => Object.values(entry).includes(texture));
    expect(held).toBe(false);
  });

  it('leaves textures untouched', async () => {
    const { add } = await overlayScene();
    const texture = Object.preventExtensions(new THREE.Texture());
    expect(() => add('r', texture)).not.toThrow();
    expect(Object.hasOwn(texture, 'needsUpdate')).toBe(false);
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
