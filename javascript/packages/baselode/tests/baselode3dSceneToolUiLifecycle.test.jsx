/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { act, create as createTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

// WebGL is unavailable here: a stand-in scene records the calls made to it.
const instances = [];
vi.mock('../src/viz/baselode3dScene.js', () => ({
  default: class {
    constructor() {
      this.calls = [];
      this.disposed = false;
      instances.push(this);
      return new Proxy(this, {
        get: (target, key) => {
          if (key in target) return target[key];
          return (...args) => { target.calls.push([key, ...args]); };
        },
      });
    }

    dispose() {
      this.disposed = true;
    }

    getProjection() {
      return this.projection || 'perspective';
    }

    setProjection(mode) {
      this.calls.push(['setProjection', mode]);
      this.projection = mode;
    }

    // Bounds as the real scene keeps them: set by drillholes or blocks.
    resetBounds() {
      this.calls.push(['resetBounds']);
      this.lastBounds = null;
    }

    setDrillholes(...args) {
      this.calls.push(['setDrillholes', ...args]);
      this.lastBounds = { holes: true };
    }

    setBlocks(...args) {
      this.calls.push(['setBlocks', ...args]);
      if (args[0]) this.lastBounds = { blocks: true };
    }
  },
}));

vi.mock('../src/viz/rasterOverlayScene.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createRasterOverlay: async (overlay) => {
    if (overlay.fail) throw new Error('raster failed');
    return { id: overlay.id, mesh: {} };
  },
}));

import Baselode3DScene from '../src/viz/baselode3dScene.js';
import { Baselode3DSceneToolUI, withMeasuredDepths } from '../src/tool-ui/Baselode3DSceneToolUI.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const holes = [{ holeId: 'DH1', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -10 }] }];

async function render(props) {
  let renderer;
  await act(async () => {
    renderer = createTestRenderer(<Baselode3DSceneToolUI {...props} />, { createNodeMock: () => ({}) });
  });
  return renderer;
}

async function update(renderer, props) {
  await act(async () => {
    renderer.update(<Baselode3DSceneToolUI {...props} />);
  });
}

function names(scene) {
  return scene.calls.map(([name]) => name);
}

afterEach(() => {
  instances.length = 0;
});

describe('Baselode3DSceneToolUI scene lifecycle', () => {
  it('creates one scene per mount and applies props through setters', async () => {
    const drillholes = { holes };
    const renderer = await render({ drillholes, camera: { focusPadding: 1.5 } });
    expect(instances).toHaveLength(1);
    const [scene] = instances;
    expect(names(scene)).toEqual(expect.arrayContaining(['init', 'setBackground', 'setControlMode', 'setDrillholes', 'focusOnLastBounds']));

    scene.calls.length = 0;
    await update(renderer, { drillholes, camera: { focusPadding: 1.5 }, background: 'black' });
    expect(instances).toHaveLength(1);
    expect(names(scene)).toEqual(['setBackground']);

    await act(async () => renderer.unmount());
    expect(scene.disposed).toBe(true);
  });

  it('ignores a new camera object with equal values', async () => {
    const drillholes = { holes };
    const renderer = await render({ drillholes, camera: { viewState: { zoom: 2 } } });
    const [scene] = instances;
    scene.calls.length = 0;
    await update(renderer, { drillholes, camera: { viewState: { zoom: 2 } } });
    expect(scene.calls).toEqual([]);
    await update(renderer, { drillholes, camera: { viewState: { zoom: 3 } } });
    expect(scene.calls).toEqual([['resize'], ['setViewState', { zoom: 3 }]]);
    expect(instances).toHaveLength(1);
  });

  it('replaces content and re-frames when the data changes', async () => {
    const renderer = await render({ drillholes: { holes } });
    const [scene] = instances;
    scene.calls.length = 0;
    await update(renderer, { drillholes: { holes: [] }, blocks: { data: [{ x: 0 }], selectedProperty: 'grade' } });
    expect(names(scene)).toEqual([
      'resize', 'selectObject', 'resetBounds', 'clearDrillholes', 'clearStripLogs', 'setStructuralDiscs', 'setBlocks',
      'resize', 'focusOnLastBounds',
    ]);
    expect(scene.calls[1]).toEqual(['selectObject', null]);
    expect(instances).toHaveLength(1);
  });

  it('returns to the starting view when the content has no bounds', async () => {
    const renderer = await render({ drillholes: { holes } });
    const [scene] = instances;
    scene.calls.length = 0;
    await update(renderer, { rasterOverlays: [{ id: 'r' }] });
    expect(names(scene)).toContain('resetView');
    expect(names(scene)).not.toContain('focusOnLastBounds');
  });

  it('removes the raster overlays it added when they change', async () => {
    const renderer = await render({ rasterOverlays: [{ id: 'a' }] });
    const [scene] = instances;
    expect(scene.calls.filter(([name]) => name === 'addRasterOverlay')).toHaveLength(1);
    scene.calls.length = 0;
    await update(renderer, { rasterOverlays: [{ id: 'b' }] });
    expect(scene.calls.map(([name, arg]) => [name, arg?.id ?? arg])).toEqual([
      ['removeRasterOverlay', 'a'],
      ['addRasterOverlay', 'b'],
    ]);
  });

  it('does not re-apply content when the parent re-renders with the same props', async () => {
    const drillholes = { holes };
    const renderer = await render({ drillholes });
    const [scene] = instances;
    scene.calls.length = 0;
    await update(renderer, { drillholes });
    expect(scene.calls).toEqual([]);
  });

  it('applies views and fits to the perspective camera', async () => {
    const drillholes = { holes };
    const renderer = await render({ drillholes });
    const [scene] = instances;
    scene.projection = 'orthographic'; // the user pressed 5
    scene.calls.length = 0;
    await update(renderer, { drillholes, camera: { viewState: { zoom: 2 } } });
    expect(scene.calls).toEqual([['resize'], ['setProjection', 'perspective'], ['setViewState', { zoom: 2 }]]);
  });

  it('stops a running fit when fitting is turned off', async () => {
    const drillholes = { holes };
    const renderer = await render({ drillholes, camera: { fitToBounds: true } });
    const [scene] = instances;
    scene.calls.length = 0;
    await update(renderer, { drillholes, camera: { fitToBounds: false } });
    expect(names(scene)).toEqual(['resize', 'stopCameraAnimation']);
  });

  it('treats camera values with reordered keys as equal', async () => {
    const drillholes = { holes };
    const renderer = await render({ drillholes, camera: { fitToBounds: true, focusPadding: 1.5 } });
    const [scene] = instances;
    scene.calls.length = 0;
    await update(renderer, { drillholes, camera: { focusPadding: 1.5, fitToBounds: true } });
    expect(scene.calls).toEqual([]);
  });

  it('still clears later layers when one fails, and shows then clears the error', async () => {
    const renderer = await render({ blocks: { data: [{ x: 0 }], selectedProperty: 'grade' } });
    const [scene] = instances;
    scene.setStripLogs = () => { throw new Error('bad strip log options'); };
    scene.calls.length = 0;
    await update(renderer, { drillholes: { holes }, stripLogs: [{ column: 'cu' }] });
    expect(scene.calls.filter(([name]) => name === 'setBlocks')).toEqual([['setBlocks', null]]);
    expect(JSON.stringify(renderer.toJSON())).toContain('bad strip log options');
    await update(renderer, { drillholes: { holes } });
    expect(JSON.stringify(renderer.toJSON())).not.toContain('Scene error');
  });

  it('clears a raster error once the overlays change', async () => {
    const renderer = await render({ rasterOverlays: [{ id: 'bad', fail: true }] });
    expect(JSON.stringify(renderer.toJSON())).toContain('raster failed');
    await update(renderer, { rasterOverlays: [{ id: 'good' }] });
    expect(JSON.stringify(renderer.toJSON())).not.toContain('Scene error');
  });

  it('keeps one live scene through many prop changes', async () => {
    const renderer = await render({ drillholes: { holes } });
    for (let i = 0; i < 40; i += 1) {
      await update(renderer, { drillholes: { holes }, background: i % 2 ? 'black' : 'white', camera: { focusPadding: 1 + i / 100 } });
    }
    expect(instances).toHaveLength(1);
    expect(instances[0].disposed).toBe(false);
  });
});

describe('Baselode3DScene.dispose', async () => {
  const { default: RealScene } = await vi.importActual('../src/viz/baselode3dScene.js');

  it('can be initialised again after disposal, and disposes again', () => {
    const scene = new RealScene({ gizmo: false, environment: false, pivotIndicator: false, keyboard: false });
    scene.renderer = { dispose: vi.fn(), forceContextLoss: vi.fn(), domElement: {} };
    scene.dispose();
    // As init() does on a fresh start.
    scene._disposed = false;
    const second = { dispose: vi.fn(), forceContextLoss: vi.fn(), domElement: {} };
    scene.renderer = second;
    scene.dispose();
    expect(second.forceContextLoss).toHaveBeenCalledTimes(1);
  });

  it('resets the clipping range of both cameras, the anchors and any camera tween', () => {
    const scene = new RealScene({ gizmo: false, environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene.lastBounds = { minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1 };
    scene._syncAnchors();
    expect(scene.anchors.gridInfo).not.toBe(null);
    // Orthographic shown, perspective parked with the model's clip range.
    scene._perspectiveCamera = new THREE.PerspectiveCamera(28, 1, 3, 15);
    scene.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    scene._cameraTween = { running: true };
    scene.resetBounds();
    expect(scene.lastBounds).toBe(null);
    expect([scene._perspectiveCamera.near, scene._perspectiveCamera.far]).toEqual([0.05, 1_000_000]);
    expect(scene.anchors.gridInfo).toBe(null);
    expect(scene.anchors.grid ?? null).toBe(null);
    expect(scene._cameraTween).toBe(null);
  });

  it('resets the view to the starting pose and projection, and syncs walk mode', () => {
    const scene = new RealScene({ gizmo: false, environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.camera.up.set(0, 0, 1);
    scene.camera.position.set(1000, 0, 5);
    scene.setProjection = vi.fn(function setProjection() {
      scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
      return true;
    });
    scene.flyControls = { enabled: true, syncFromCamera: vi.fn() };
    scene.camera = new THREE.OrthographicCamera(-500, 500, 500, -500, 0.1, 1e5);
    scene.resetView();
    expect(scene.setProjection).toHaveBeenCalledWith('perspective');
    expect(scene.camera.isPerspectiveCamera).toBe(true);
    expect(scene.camera.position.toArray()).toEqual([50, 50, 50]);
    expect(scene.flyControls.syncFromCamera).toHaveBeenCalled();
  });

  it('takes the camera over from a gizmo turn and syncs walk mode when a view is set', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.camera.up.set(0, 0, 1);
    scene.controls = { enabled: false, target: new THREE.Vector3(), update() {} };
    scene.controlMode = 'orbit';
    scene.gizmo = { animating: true, dispose() {} };
    scene.flyControls = { enabled: true, syncFromCamera: vi.fn() };
    scene.setViewState({ camera: { x: 10, y: 0, z: 5 }, target: { x: 0, y: 0, z: 0 } });
    expect(scene.gizmo.animating).toBe(false);
    expect(scene.controls.enabled).toBe(true);
    expect(scene.flyControls.syncFromCamera).toHaveBeenCalled();
  });

  it('leaves the camera alone for an incomplete view', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.controls = { enabled: false, target: new THREE.Vector3(), update() {} };
    scene.gizmo = { animating: true, dispose() {} };
    expect(scene.setViewState({ zoom: 2 })).toBe(false);
    expect(scene.gizmo.animating).toBe(true);
  });

  it('keeps a straight-down view when syncing walk mode', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1e6);
    scene.camera.up.set(0, 0, 1);
    scene.controls = { enabled: true, target: new THREE.Vector3(), update() {} };
    scene.flyControls = {
      enabled: true,
      // As WalkControls does: clamp the pitch and re-aim the camera.
      syncFromCamera: vi.fn(() => { scene.camera.rotateX(0.02); }),
    };
    scene.setViewState({ camera: { x: 0, y: 0, z: 10_000 }, target: { x: 0, y: 0, z: 0 } });
    const forward = new THREE.Vector3();
    scene.camera.getWorldDirection(forward);
    expect(forward.z).toBeCloseTo(-1, 5); // a 0.02 rad clamp would be 2e-4 off
    expect(scene.flyControls.syncFromCamera).toHaveBeenCalled();
  });

  it('returns to perspective when switching to walk mode', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    scene.controls = { enabled: true, target: new THREE.Vector3(), update() {} };
    scene.flyControls = { enabled: false, syncFromCamera() {}, setSpeedFromBounds() {} };
    scene.setProjection = vi.fn(() => { scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000); return true; });
    const onProjection = vi.fn();
    scene.setProjectionChangeHandler(onProjection);
    scene.setControlMode('fly');
    expect(scene.setProjection).toHaveBeenCalledWith('perspective');
    expect(onProjection).toHaveBeenCalledWith('perspective');
    expect(scene.flyControls.enabled).toBe(true);
  });

  it('syncs walk heading when a fit ends on its first frame', () => {
    const scene = new RealScene({ gizmo: false, environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.renderer = { clear() {}, render() {} };
    scene.container = { clientWidth: 400, clientHeight: 400 };
    scene.flyControls = { enabled: true, syncFromCamera: vi.fn(), update() {} };
    // A fit set up this frame whose time is already up (a resumed tab).
    scene.controls = { enabled: false, target: new THREE.Vector3(), update() {} };
    scene._cameraTween = {
      start: -10_000, duration: 10,
      fromPos: new THREE.Vector3(), toPos: new THREE.Vector3(1, 1, 1),
      fromTarget: new THREE.Vector3(), toTarget: new THREE.Vector3(),
    };
    scene._tick(0, 0.016);
    expect(scene._cameraTween).toBe(null);
    expect(scene.flyControls.syncFromCamera).toHaveBeenCalledTimes(1);
  });

  it('keeps orbit input as the host set it when the background changes without a gizmo turn', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene._createGizmo = vi.fn();
    scene.controls = { enabled: false };
    scene.controlMode = 'orbit';
    scene.isDarkBackground = false;
    scene.gizmo = { animating: false };
    scene.setBackground('black');
    expect(scene.controls.enabled).toBe(false);
  });

  it('re-enables orbit input when the background replaces the gizmo mid-drag', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene._createGizmo = vi.fn();
    scene.controls = { enabled: false }; // disabled by the gizmo for a drag
    scene.controlMode = 'orbit';
    scene.isDarkBackground = false;
    scene.gizmo = { animating: false }; // drags do not set animating
    scene._gizmoInteracting = true;
    scene.setBackground('black');
    expect(scene.controls.enabled).toBe(true);
  });

  it('keeps orbit input off when a gizmo drag ends after switching to walk mode', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.controls = { enabled: true, target: new THREE.Vector3(), update() {} };
    scene.flyControls = { enabled: false, syncFromCamera: vi.fn(), setSpeedFromBounds() {} };
    const gizmo = new THREE.EventDispatcher();
    gizmo.animating = false;
    // As attachControls does: the gizmo toggles orbit input itself.
    gizmo.addEventListener('start', () => { scene.controls.enabled = false; });
    gizmo.addEventListener('end', () => { scene.controls.enabled = true; });
    scene.gizmo = gizmo;
    scene._watchGizmo();
    gizmo.dispatchEvent({ type: 'start' }); // drag starts
    scene.setControlMode('fly');
    scene.flyControls.syncFromCamera.mockClear();
    gizmo.dispatchEvent({ type: 'end' }); // pointer released
    expect(scene.controls.enabled).toBe(false);
    expect(scene.flyControls.syncFromCamera).toHaveBeenCalledTimes(1);
    expect(scene._gizmoInteracting).toBe(false);
  });

  it('detaches a gizmo replaced mid-drag from the scene camera', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.camera.position.set(10, 0, 5);
    const gizmo = new THREE.Object3D();
    gizmo.camera = scene.camera;
    gizmo.dispose = () => {};
    scene.gizmo = gizmo;
    scene._gizmoInteracting = true; // a drag in progress
    scene._disposeGizmo();
    // The drag's document pointermove handler, still live after dispose():
    gizmo.camera.position.set(-50, 20, 1);
    expect(scene.camera.position.toArray()).toEqual([10, 0, 5]);
  });

  it('ends a gizmo drag when a view is set in code', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.camera.up.set(0, 0, 1);
    scene.controls = { enabled: false, target: new THREE.Vector3(), update() {} };
    scene.controlMode = 'orbit';
    const dragging = { animating: false };
    scene.gizmo = dragging;
    scene._gizmoInteracting = true;
    scene._createGizmo = vi.fn(() => { scene.gizmo = { animating: false }; scene._gizmoInteracting = false; });
    scene.setViewState({ camera: { x: 10, y: 0, z: 5 }, target: { x: 0, y: 0, z: 0 } });
    expect(scene._createGizmo).toHaveBeenCalledTimes(1);
    expect(scene.gizmo).not.toBe(dragging);
    expect(scene.controls.enabled).toBe(true);
  });

  it('syncs walk heading when the background replaces a gizmo mid-drag', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.controls = { enabled: false };
    scene.controlMode = 'fly';
    scene.flyControls = { enabled: true, syncFromCamera: vi.fn() };
    scene.gizmo = { animating: false };
    scene._gizmoInteracting = true;
    scene._createGizmo = vi.fn();
    scene.isDarkBackground = false;
    scene.setBackground('black');
    expect(scene.flyControls.syncFromCamera).toHaveBeenCalledTimes(1);
    expect(scene.controls.enabled).toBe(false);
  });

  it('fits along the walking direction, not toward a stale orbit target', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1e5);
    scene.camera.up.set(0, 0, 1);
    scene.controls = { enabled: false, target: new THREE.Vector3(0, 0, 0), update() {} };
    scene.controlMode = 'fly';
    // Walked past the orbit target, looking north (+Y).
    scene.camera.position.set(0, 50, 0);
    scene.camera.lookAt(0, 100, 0);
    scene.lastBounds = { minX: -10, maxX: 10, minY: 190, maxY: 210, minZ: -10, maxZ: 10 };
    scene.focusOnLastBounds(1.2, { animate: false });
    const forward = new THREE.Vector3();
    scene.camera.getWorldDirection(forward);
    expect(forward.y).toBeGreaterThan(0.99); // still facing north
    expect(scene.camera.position.y).toBeLessThan(190); // south of the content
  });

  it('keeps a straight-down view when switching to walk mode', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1e6);
    scene.camera.up.set(0, 0, 1);
    scene.camera.position.set(0, 0, 10_000);
    scene.camera.lookAt(0, 0, 0);
    scene.controls = { enabled: true, target: new THREE.Vector3(), update() {} };
    scene.flyControls = {
      enabled: false,
      syncFromCamera: vi.fn(() => { scene.camera.rotateX(0.02); }), // clamps and re-aims
      setSpeedFromBounds() {},
    };
    scene.setControlMode('fly');
    const forward = new THREE.Vector3();
    scene.camera.getWorldDirection(forward);
    expect(forward.z).toBeCloseTo(-1, 5);
  });

  it('ignores start events from a replaced gizmo', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    const old = new THREE.EventDispatcher();
    scene.gizmo = old;
    scene._watchGizmo();
    scene.gizmo = new THREE.EventDispatcher();
    old.dispatchEvent({ type: 'start' }); // its surviving document listener
    expect(scene._gizmoInteracting).toBeFalsy();
  });

  it('disposes a gizmo whatever the camera userData holds', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.camera.userData.self = scene.camera.userData; // not JSON-cloneable
    scene.camera.userData.big = 1n;
    const gizmo = new THREE.Object3D();
    gizmo.camera = scene.camera;
    gizmo.dispose = () => {};
    scene.gizmo = gizmo;
    scene._gizmoInteracting = true;
    expect(() => scene._disposeGizmo()).not.toThrow();
    expect(gizmo.camera).not.toBe(scene.camera);
  });

  it('leaves an active section view alone on reset, and resets its parked camera', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    const section = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    section.position.set(5, 0, 0);
    const parked = new THREE.PerspectiveCamera(28, 1, 50, 900); // model-specific clipping
    scene.camera = section;
    scene.controls = { enabled: false, target: new THREE.Vector3(), update() {} };
    scene._baselodeViewingHelper = { active: true, saved: { camera: parked } };
    scene.resetBounds();
    expect([parked.near, parked.far]).toEqual([0.05, 1_000_000]);
    scene.resetView();
    expect(scene.camera).toBe(section);
    expect(section.position.toArray()).toEqual([5, 0, 0]);
  });

  it('resets the view while a slice (which only clips) is active', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.camera.position.set(400, 0, 0);
    scene.controls = { enabled: true, target: new THREE.Vector3(100, 0, 0), update() {} };
    scene._baselodeViewingHelper = { active: true, saved: null }; // a SliceHelper
    scene.resetView();
    expect(scene.camera.position.toArray()).toEqual([50, 50, 50]);
  });

  it('leaves a running animation alone when there are no bounds to fit', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.controls = { enabled: true, target: new THREE.Vector3(), update() {} };
    const tween = { start: 0, duration: 300 };
    scene._cameraTween = tween;
    scene.focusOnLastBounds();
    expect(scene._cameraTween).toBe(tween);
  });

  it('forgets a cancelled gizmo turn when the background changes later', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.controls = { enabled: false, target: new THREE.Vector3(), update() {} };
    scene.controlMode = 'orbit';
    scene.gizmo = { animating: true };
    scene._gizmoInteracting = true;
    scene.stopCameraAnimation();
    scene.controls.enabled = false; // the host turns orbit input off
    scene._createGizmo = vi.fn();
    scene.isDarkBackground = false;
    scene.setBackground('black');
    expect(scene.controls.enabled).toBe(false);
  });

  it('disposes every gizmo material, texture and geometry', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    const gizmo = new THREE.Object3D();
    const parts = Array.from({ length: 7 }, () => {
      const map = new THREE.Texture();
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map }));
      gizmo.add(mesh);
      return { mesh, disposed: [vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh.material, 'dispose'), vi.spyOn(map, 'dispose')] };
    });
    // As three-viewport-gizmo 2.2 does: remove while iterating, skipping some.
    gizmo.dispose = () => { gizmo.children.forEach((child) => gizmo.remove(child)); };
    scene.gizmo = gizmo;
    scene._disposeGizmo();
    parts.forEach(({ disposed }) => disposed.forEach((spy) => expect(spy).toHaveBeenCalled()));
    expect(scene.gizmo).toBe(null);
  });

  it('resizes the gizmo without driving the orbit controls', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.container = { clientWidth: 400, clientHeight: 300 };
    scene.renderer = { setSize() {} };
    scene.gizmo = { update: vi.fn() };
    scene.resize();
    expect(scene.gizmo.update).toHaveBeenCalledWith(false);
  });

  it('refreshes the gizmo when the view is reset', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.gizmo = { animating: false, cameraUpdate: vi.fn() };
    scene.resetView();
    expect(scene.gizmo.cameraUpdate).toHaveBeenCalled();
  });

  it('syncs walk heading when a fit is cancelled outside the tween', () => {
    const scene = new RealScene({ gizmo: false, environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.renderer = { clear() {}, render() {} };
    scene.container = { clientWidth: 400, clientHeight: 400 };
    scene.flyControls = { enabled: true, syncFromCamera: vi.fn(), update() {} };
    scene._tweenWasActive = true; // a fit was running on the last frame
    scene._cameraTween = null; // and was cancelled since, say by a key handler
    scene._tick(0, 0.016);
    expect(scene.flyControls.syncFromCamera).toHaveBeenCalledTimes(1);
    scene._tick(16, 0.016);
    expect(scene.flyControls.syncFromCamera).toHaveBeenCalledTimes(1);
  });

  it('rejects views with null vectors without throwing', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    expect(scene.setViewState({ camera: null })).toBe(false);
    expect(scene.setViewState({ camera: { x: 1, y: 2, z: 3 }, target: null })).toBe(false);
    expect(scene.setViewState(null)).toBe(false);
  });

  it('restores the default walking speed when the bounds are reset', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene.flyControls = { movementSpeed: 5000, setSpeedFromBounds() {} };
    scene.resetBounds();
    expect(scene.flyControls.movementSpeed).toBe(50);
  });

  it('stops a gizmo turn when switching to walk mode', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 1000);
    scene.controls = { enabled: false, target: new THREE.Vector3(), update() {} };
    scene.gizmo = { animating: true, dispose() {} };
    scene.flyControls = { enabled: false, syncFromCamera() {}, setSpeedFromBounds() {} };
    scene.setControlMode('fly');
    expect(scene.gizmo.animating).toBe(false);
    expect(scene.controls.enabled).toBe(false);
    expect(scene.flyControls.enabled).toBe(true);
  });

  it('re-enables orbit input when the background replaces the gizmo', () => {
    const scene = new RealScene({ environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    scene._createGizmo = vi.fn();
    scene.controls = { enabled: false }; // disabled by a gizmo turn in progress
    scene.gizmo = { animating: true };
    scene.controlMode = 'orbit';
    scene.isDarkBackground = false;
    scene.setBackground('black');
    expect(scene._createGizmo).toHaveBeenCalled();
    expect(scene.controls.enabled).toBe(true);
  });

  it('releases the WebGL context once, however often it is called', () => {
    const scene = new RealScene({ gizmo: false, environment: false, pivotIndicator: false, keyboard: false });
    scene.scene = new THREE.Scene();
    const renderer = { dispose: vi.fn(), forceContextLoss: vi.fn(), domElement: {} };
    scene.renderer = renderer;
    scene.dispose();
    scene.dispose();
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1);
    expect(scene.renderer).toBe(null);
  });

  it('is the mocked class in the Tool UI tests above', () => {
    expect(Baselode3DScene).not.toBe(RealScene);
  });
});

describe('withMeasuredDepths', () => {
  it('keeps holes whose points all have md', () => {
    const hole = { id: 'A', points: [{ x: 0, y: 0, z: 0, md: 5 }, { x: 0, y: 0, z: -10, md: 15 }] };
    expect(withMeasuredDepths([hole])[0]).toBe(hole);
  });

  it('measures depths along the trace from the collar, as the tubes do', () => {
    const [hole] = withMeasuredDepths([{
      id: 'A',
      au: 1,
      points: [{ x: 0, y: 0, z: 0, md: 2, cu: 3 }, { x: 0, y: 0, z: -30, md: null }, { x: 40, y: 0, z: -30 }],
    }]);
    expect(hole.au).toBe(1);
    expect(hole.points.map((point) => point.md)).toEqual([2, 32, 72]);
    expect(hole.points[0].cu).toBe(3);
  });

  it('reports a malformed trace as a scene error and still draws the other layers', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const renderer = await render({
      id: 'scene',
      drillholes: { holes: [{ id: 'A', points: [null, { x: 0, y: 0, z: -10 }] }] },
      blocks: { data: [{ x: 0, y: 0, z: 0, au: 1 }], selectedProperty: 'au' },
    });
    const scene = instances.at(-1);
    expect(scene.calls.some(([name]) => name === 'setBlocks')).toBe(true);
    expect(JSON.stringify(renderer.toJSON())).toContain('Scene error');
    error.mockRestore();
    await act(async () => renderer.unmount());
  });

  it('places structures and strip logs on the filled depths', async () => {
    const renderer = await render({
      id: 'scene',
      drillholes: { holes: [{ id: 'A', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -100 }] }] },
      structuralDiscs: { structures: [{ hole_id: 'A', depth: 50, dip: 45, azimuth: 90 }] },
    });
    const scene = instances.at(-1);
    const call = scene.calls.find(([name]) => name === 'setStructuralDiscs');
    expect(call[2][0].points.map((point) => point.md)).toEqual([0, 100]);
    await act(async () => renderer.unmount());
  });
});
