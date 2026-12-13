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
  },
}));

vi.mock('../src/viz/rasterOverlayScene.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createRasterOverlay: async (overlay) => ({ id: overlay.id, mesh: {} }),
}));

import Baselode3DScene from '../src/viz/baselode3dScene.js';
import { Baselode3DSceneToolUI } from '../src/tool-ui/Baselode3DSceneToolUI.jsx';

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
    expect(scene.calls).toEqual([['setViewState', { zoom: 3 }]]);
    expect(instances).toHaveLength(1);
  });

  it('replaces content and re-frames when the data changes', async () => {
    const renderer = await render({ drillholes: { holes } });
    const [scene] = instances;
    scene.calls.length = 0;
    await update(renderer, { drillholes: { holes: [] }, blocks: { data: [{ x: 0 }], selectedProperty: 'grade' } });
    expect(names(scene)).toEqual([
      'clearDrillholes', 'clearStripLogs', 'setStructuralDiscs', 'setBlocks', 'focusOnLastBounds',
    ]);
    expect(instances).toHaveLength(1);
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
