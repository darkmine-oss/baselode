/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  animateCameraTo,
  updateCameraTween,
  cancelCameraTween,
  fitCameraToBounds,
  fitDistanceForRadius,
  focusOnPoint,
  setOrbitDepth,
  viewFromDirection,
  setProjection,
  updateClipPlanes,
  getCameraHeading,
  unitsPerPixel,
  lookDown,
} from '../src/viz/baselode3dCameraControls.js';
import { WalkControls, azimuthPitchFromForward, forwardFromAzimuthPitch } from '../src/viz/walkControls.js';

function makeState() {
  const camera = new THREE.PerspectiveCamera(28, 1.5, 0.1, 1000);
  camera.up.set(0, 0, 1);
  camera.position.set(100, 100, 100);
  const state = {
    camera,
    controls: { target: new THREE.Vector3(0, 0, 0), object: camera, update() { this.updates = (this.updates || 0) + 1; } },
    _tmpDir: new THREE.Vector3(),
  };
  camera.lookAt(state.controls.target);
  return state;
}

const bounds = { minX: -100, maxX: 100, minY: -50, maxY: 50, minZ: -200, maxZ: 0 };

describe('camera tweens', () => {
  it('interpolates position and target with an ease-out and lands exactly', () => {
    const state = makeState();
    animateCameraTo(state, { position: { x: 0, y: -300, z: 50 }, target: { x: 0, y: 0, z: -100 }, durationMs: 100 });
    state._cameraTween.start = 1000.25;
    const start = state._cameraTween.start;
    expect(updateCameraTween(state, start + 50)).toBe(true);
    // ease-out: more than halfway after half the time
    expect(state.camera.position.y).toBeLessThan(-100 - 200 * 0.5);
    expect(updateCameraTween(state, start + 100)).toBe(false);
    expect(state.camera.position.toArray()).toEqual([0, -300, 50]);
    expect(state.controls.target.toArray()).toEqual([0, 0, -100]);
    expect(state.camera.up.z).toBe(1);
    expect(state._cameraTween).toBeNull();
  });

  it('applies immediately when the duration is zero and can be cancelled', () => {
    const state = makeState();
    animateCameraTo(state, { position: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 }, durationMs: 0 });
    expect(state.camera.position.toArray()).toEqual([1, 2, 3]);
    animateCameraTo(state, { position: { x: 9, y: 9, z: 9 }, target: { x: 0, y: 0, z: 0 }, durationMs: 500 });
    cancelCameraTween(state);
    expect(state._cameraTween).toBeNull();
    expect(updateCameraTween(state, 1e9)).toBe(false);
  });
});

describe('fit and focus', () => {
  it('fitCameraToBounds keeps the view direction and frames the bounding sphere for the FOV', () => {
    const state = makeState();
    const dirBefore = state.camera.position.clone().sub(state.controls.target).normalize();
    fitCameraToBounds(state, bounds, { padding: 1 });
    const centre = new THREE.Vector3(0, 0, -100);
    expect(state.controls.target.distanceTo(centre)).toBeLessThan(1e-6);
    const dirAfter = state.camera.position.clone().sub(centre).normalize();
    expect(dirAfter.dot(dirBefore)).toBeCloseTo(1, 5);
    const radius = 0.5 * Math.sqrt(200 ** 2 + 100 ** 2 + 200 ** 2);
    expect(state.camera.position.distanceTo(centre)).toBeCloseTo(fitDistanceForRadius(state.camera, radius, 1), 4);
  });

  it('fitDistanceForRadius uses the narrower of the vertical and horizontal fields of view', () => {
    const wide = { fov: 28, aspect: 2 };
    const tall = { fov: 28, aspect: 0.5 };
    expect(fitDistanceForRadius(tall, 10)).toBeGreaterThan(fitDistanceForRadius(wide, 10));
  });

  it('focusOnPoint moves the pivot and dollies along the existing direction', () => {
    const state = makeState();
    focusOnPoint(state, { x: 50, y: 0, z: -20 }, { distance: 30 });
    expect(state.controls.target.toArray()).toEqual([50, 0, -20]);
    expect(state.camera.position.distanceTo(state.controls.target)).toBeCloseTo(30, 5);
  });

  it('setOrbitDepth slides the target along the view axis without moving the camera', () => {
    const state = makeState();
    const before = state.camera.position.clone();
    const forward = new THREE.Vector3();
    state.camera.getWorldDirection(forward);
    setOrbitDepth(state, 40);
    expect(state.camera.position.distanceTo(before)).toBe(0);
    expect(state.camera.position.distanceTo(state.controls.target)).toBeCloseTo(40, 5);
    const toTarget = state.controls.target.clone().sub(state.camera.position).normalize();
    expect(toTarget.dot(forward)).toBeCloseTo(1, 5);
  });

  it('lookDown keeps the current target rather than snapping to the origin', () => {
    const state = makeState();
    state.controls.target.set(500, 600, -50);
    lookDown(state, 1000);
    expect(state.camera.position.z).toBeCloseTo(950);
    expect(state.camera.position.y).toBeCloseTo(600);
    expect(state.controls.target.toArray()).toEqual([500, 600, -50]);
  });
});

describe('view presets and heading', () => {
  it('viewFromDirection keeps the orbit distance and reports the matching heading', () => {
    const state = makeState();
    const d = state.camera.position.distanceTo(state.controls.target);
    viewFromDirection(state, 'north');
    expect(state.camera.position.distanceTo(state.controls.target)).toBeCloseTo(d, 5);
    expect(getCameraHeading(state).azimuthDeg).toBeCloseTo(0, 5);
    viewFromDirection(state, 'east');
    expect(getCameraHeading(state).azimuthDeg).toBeCloseTo(90, 5);
    viewFromDirection(state, 'top');
    expect(getCameraHeading(state).pitchDeg).toBeLessThan(-89);
    expect(state.camera.up.z).toBe(1);
  });

  it('getCameraHeading follows the camera orientation, not the stale orbit target', () => {
    const state = makeState();
    // Walk mode: camera turned to look east while the target stays put.
    state.camera.up.set(0, 0, 1);
    state.camera.lookAt(state.camera.position.clone().add(new THREE.Vector3(1, 0, 0)));
    expect(getCameraHeading(state).azimuthDeg).toBeCloseTo(90, 4);
    expect(getCameraHeading(state).pitchDeg).toBeCloseTo(0, 4);
  });

  it('focusOnPoint in orthographic mode frames by zoom instead of moving along the axis', () => {
    const state = makeState();
    const create = (l, r, t, b, n, f) => new THREE.OrthographicCamera(l, r, t, b, n, f);
    setProjection(state, 'orthographic', { createOrthographic: create });
    const before = state.camera.position.distanceTo(state.controls.target);
    const zoomBefore = state.camera.zoom;
    focusOnPoint(state, { x: 10, y: 10, z: 0 }, { distance: 5 });
    expect(state.controls.target.toArray()).toEqual([10, 10, 0]);
    expect(state.camera.position.distanceTo(state.controls.target)).toBeCloseTo(before, 4);
    expect(state.camera.zoom).toBeGreaterThan(zoomBefore);
  });

  it('unitsPerPixel matches the frustum height at the target', () => {
    const state = makeState();
    const dist = state.camera.position.distanceTo(state.controls.target);
    const expected = (2 * dist * Math.tan(THREE.MathUtils.degToRad(28) / 2)) / 600;
    expect(unitsPerPixel(state, 600)).toBeCloseTo(expected, 8);
  });
});

describe('projection and clip planes', () => {
  it('swaps to an orthographic camera preserving apparent size, and back', () => {
    const state = makeState();
    state.gizmo = { camera: state.camera };
    state._composer = { passes: [{ camera: state.camera }, { renderCamera: state.camera }] };
    const create = (l, r, t, b, n, f) => new THREE.OrthographicCamera(l, r, t, b, n, f);
    const dist = state.camera.position.distanceTo(state.controls.target);
    expect(setProjection(state, 'orthographic', { createOrthographic: create })).toBe(true);
    expect(state.camera.isOrthographicCamera).toBe(true);
    expect(state.gizmo.camera).toBe(state.camera);
    expect(state._composer.passes[1].renderCamera).toBe(state.camera);
    const halfHeight = dist * Math.tan(THREE.MathUtils.degToRad(14));
    expect(state.camera.top).toBeCloseTo(halfHeight, 5);
    expect(setProjection(state, 'perspective', { createOrthographic: create })).toBe(true);
    expect(state.camera.isPerspectiveCamera).toBe(true);
    expect(state.camera.position.distanceTo(state.controls.target)).toBeCloseTo(dist, 4);
  });

  it('refuses to change projection while a section helper owns the camera', () => {
    const state = makeState();
    // A SectionHelper parks the scene's camera while it shows its own.
    state._baselodeViewingHelper = { active: true, saved: { camera: new THREE.PerspectiveCamera() } };
    expect(setProjection(state, 'orthographic', { createOrthographic: () => new THREE.OrthographicCamera() })).toBe(false);
  });

  it('changes projection while a slice, which only clips, is active', () => {
    const state = makeState();
    state._baselodeViewingHelper = { active: true, saved: null };
    expect(setProjection(state, 'orthographic', { createOrthographic: () => new THREE.OrthographicCamera() })).toBe(true);
  });

  it('updateClipPlanes tightens near/far around the scene bounds', () => {
    const state = makeState();
    state.lastBounds = bounds;
    expect(updateClipPlanes(state)).toBe(true);
    expect(state.camera.far).toBeGreaterThan(state.camera.position.distanceTo(new THREE.Vector3(0, 0, -100)));
    expect(state.camera.near).toBeGreaterThan(0);
    expect(state.camera.far / state.camera.near).toBeLessThan(1e6);
    expect(updateClipPlanes(state)).toBe(false); // no change second time
  });
});

describe('walk controls', () => {
  it('round-trips azimuth / pitch through a Z-up forward vector', () => {
    const f = forwardFromAzimuthPitch(THREE.MathUtils.degToRad(90), THREE.MathUtils.degToRad(-30));
    expect(f.x).toBeCloseTo(Math.cos(THREE.MathUtils.degToRad(30)), 6);
    expect(f.y).toBeCloseTo(0, 6);
    expect(f.z).toBeCloseTo(-0.5, 6);
    const back = azimuthPitchFromForward(f);
    expect(THREE.MathUtils.radToDeg(back.azimuth)).toBeCloseTo(90, 5);
    expect(THREE.MathUtils.radToDeg(back.pitch)).toBeCloseTo(-30, 5);
  });

  it('keeps a straight-down view through syncing and moving', () => {
    const el = makeFakeElement();
    const camera = new THREE.PerspectiveCamera();
    camera.up.set(0, 0, 1);
    camera.position.set(0, 0, 10_000);
    camera.lookAt(0, 0.001, 0); // straight down, screen-up to the north
    const walk = new WalkControls(camera, el);
    walk.enabled = true;
    walk.syncFromCamera();
    walk._keys.add('right');
    walk.update(0.1); // a sideways strafe re-applies the orientation
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    expect(forward.z).toBeLessThan(-0.99999);
    expect(THREE.MathUtils.radToDeg(walk.azimuth)).toBeCloseTo(0, 3); // heading north
    walk.dispose();
  });

  it('keeps a straight-down walk view and its heading through a fit', () => {
    for (const animate of [false, true]) {
      const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1e5);
      camera.up.set(0, 0, 1);
      camera.position.set(0, 0, 500);
      camera.lookAt(0, 0.0001, 0); // straight down, north at the top
      const before = camera.quaternion.clone();
      const state = { camera, controls: { target: new THREE.Vector3(), update() {} }, controlMode: 'fly' };
      fitCameraToBounds(state, { minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 }, { animate, durationMs: 300 });
      if (animate) {
        const start = state._cameraTween.start;
        updateCameraTween(state, start + 64);
        expect(camera.quaternion.angleTo(before)).toBeLessThan(1e-6);
        updateCameraTween(state, start + 400);
      }
      expect(camera.quaternion.angleTo(before)).toBeLessThan(1e-6);
      expect(camera.position.z).toBeGreaterThan(0.5); // above the cube
    }
  });

  it('recovers a walk camera left at NaN by bad coordinates', () => {
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1e5);
    camera.up.set(0, 0, 1);
    camera.position.set(NaN, NaN, NaN);
    camera.quaternion.set(NaN, NaN, NaN, NaN);
    const state = { camera, controls: { target: new THREE.Vector3(NaN, NaN, NaN), update() {} }, controlMode: 'fly' };
    fitCameraToBounds(state, { minX: 0, maxX: 10, minY: 0, maxY: 10, minZ: 0, maxZ: 10 }, { animate: true });
    const p = camera.position; const q = camera.quaternion;
    expect([p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite)).toBe(true);
  });

  it('drops a superseded animation when recovering a NaN camera', () => {
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1e5);
    camera.up.set(0, 0, 1);
    const onDone = vi.fn();
    const state = { camera, controls: { target: new THREE.Vector3(), update() {} } };
    camera.position.set(10, 10, 10);
    animateCameraTo(state, { position: { x: NaN, y: NaN, z: NaN }, target: { x: 0, y: 0, z: 0 }, durationMs: 300, onDone });
    updateCameraTween(state, state._cameraTween.start + 50); // the camera is now NaN
    animateCameraTo(state, { position: { x: 5, y: 5, z: 5 }, target: { x: 0, y: 0, z: 0 }, durationMs: 300 });
    expect(state._cameraTween).toBe(null);
    updateCameraTween(state, 1e12);
    expect(camera.position.toArray()).toEqual([5, 5, 5]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('starts a walk-mode fit facing the way the camera faces', () => {
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1e5);
    camera.up.set(0, 0, 1);
    camera.position.set(0, 50, 0);
    camera.lookAt(0, 100, 0); // walked past the orbit target, facing north
    const state = { camera, controls: { target: new THREE.Vector3(), update() {} }, controlMode: 'fly' };
    animateCameraTo(state, { position: { x: 0, y: 150, z: 0 }, target: { x: 0, y: 200, z: 0 }, durationMs: 300 });
    const start = state._cameraTween.start;
    for (const t of [0, 16, 64, 150]) {
      updateCameraTween(state, start + t);
      const forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      expect(forward.y).toBeGreaterThan(0.99);
    }
  });

  it('moves along the look direction without rolling and scales speed with the scene', () => {
    const el = makeFakeElement();
    const camera = new THREE.PerspectiveCamera();
    camera.up.set(0, 0, 1);
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 1, 0);
    const walk = new WalkControls(camera, el);
    walk.enabled = true;
    walk.syncFromCamera();
    walk.setSpeedFromBounds(bounds);
    expect(walk.movementSpeed).toBe(50);
    walk._keys.add('forward');
    walk.update(0.5);
    expect(camera.position.y).toBeCloseTo(25, 5);
    expect(camera.position.z).toBeCloseTo(0, 5);
    expect(camera.up.toArray()).toEqual([0, 0, 1]);
    walk._keys.clear();
    walk._keys.add('up');
    walk.update(0.1);
    expect(camera.position.z).toBeCloseTo(5, 5);
    walk.dispose();
  });
});

function makeFakeElement() {
  return {
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    removeEventListener(type) { delete this.listeners[type]; },
  };
}
