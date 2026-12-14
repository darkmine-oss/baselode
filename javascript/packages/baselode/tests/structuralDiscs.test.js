/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import {
  buildStructuralDiscs,
  clearStructuralDiscs,
  setStructuralDiscsVisible,
  getStructuralHighlightMesh,
  sortStructuralDiscs,
  structuralDiscAt,
  updateStructuralDiscsFrame,
} from '../src/viz/structuralScene.js';
import { pickScene, updateSelectionFromPointer } from '../src/viz/sceneClickHandler.js';

// Discs along x at a large northing, of different types.
function rows(count = 3, northing = 6500000) {
  const types = ['bedding', 'fault', 'joint'];
  return Array.from({ length: count }, (_, i) => ({
    x: 500000 + i * 20,
    y: northing,
    z: 300,
    dip: 0, // horizontal: the disc faces up
    azimuth: 0,
    structure_type: types[i % types.length],
    hole_id: `H${i}`,
    depth: 10 + i,
  }));
}

// The disc meshes in draw-run order: the primary, then the extra runs.
function runsOf(group) {
  return group.children.filter((c) => c.isInstancedMesh && c.userData.isStructuralDiscs && c.count > 0);
}

// three.js's transparent sort (WebGLRenderLists reversePainterSortStable)
// over the given objects, as it would compute their keys.
function drawOrder(objects, camera) {
  const projScreen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return objects.map((object) => {
    const sphere = object.boundingSphere !== undefined ? object.boundingSphere : object.geometry.boundingSphere;
    const z = new THREE.Vector4(sphere.center.x, sphere.center.y, sphere.center.z, 1)
      .applyMatrix4(object.matrixWorld).applyMatrix4(projScreen).z;
    return { object, z, id: object.id };
  }).sort((a, b) => (b.z - a.z) || (a.id - b.id)).map((item) => item.object);
}

function discMesh(group) {
  const primary = group.children.find((c) => c.isInstancedMesh && !c.userData.isStructuralDiscRun);
  expect(primary).toBeTruthy();
  return primary;
}

// A world-space ray straight down onto disc i of rows().
function rayDownOnto(i, northing = 6500000) {
  return new THREE.Raycaster(new THREE.Vector3(500000 + i * 20, northing, 1000), new THREE.Vector3(0, 0, -1));
}

describe('structural discs', () => {
  it('builds one instanced mesh with a colour per measurement', () => {
    const group = buildStructuralDiscs(rows(), { colorMap: null });
    const mesh = discMesh(group);
    expect(mesh.isInstancedMesh).toBe(true);
    expect(mesh.count).toBe(3);
    const colour = new THREE.Color();
    mesh.getColorAt(1, colour);
    expect(colour.getHex()).toBe(new THREE.Color('#dc2626').getHex()); // fault
    expect(mesh.userData.structures.map((s) => s.hole_id)).toEqual(['H0', 'H1', 'H2']);
  });

  it('keeps instance positions small next to large map coordinates', () => {
    const mesh = discMesh(buildStructuralDiscs(rows()));
    const instance = new THREE.Matrix4();
    const local = new THREE.Vector3();
    for (let i = 0; i < 3; i += 1) {
      mesh.getMatrixAt(i, instance);
      local.setFromMatrixPosition(instance);
      expect(Math.abs(local.x)).toBeLessThan(100);
      // World position in double precision, as three.js composes it.
      expect(mesh.position.x + local.x).toBe(500000 + i * 20);
      expect(mesh.position.y + local.y).toBe(6500000);
    }
  });

  it('skips rows without coordinates or orientation', () => {
    const group = buildStructuralDiscs([{ x: 1, y: 2 }, { x: 1, y: 2, z: 3, dip: null, azimuth: 4 }]);
    expect(group.children).toHaveLength(0);
  });

  it('draws the discs back to front and keeps picking in step', () => {
    const mesh = discMesh(buildStructuralDiscs(rows()));
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    // Looking along -x from the east: disc 0 (lowest x) is farthest.
    camera.position.set(500200, 6500000, 300);
    camera.lookAt(500000, 6500000, 300);
    expect(sortStructuralDiscs(mesh, camera)).toBe(false); // already far to near
    camera.position.set(499800, 6500000, 300);
    camera.lookAt(500100, 6500000, 300);
    expect(sortStructuralDiscs(mesh, camera)).toBe(true);
    expect(Array.from(mesh.userData.order)).toEqual([2, 1, 0]);
    expect(sortStructuralDiscs(mesh, camera)).toBe(false);
    // Slot 0 now draws disc 2, in disc 2's colour.
    const colour = new THREE.Color();
    mesh.getColorAt(0, colour);
    expect(colour.getHex()).toBe(new THREE.Color('#9333ea').getHex()); // joint
    mesh.updateMatrixWorld();
    for (let i = 0; i < 3; i += 1) {
      const hit = rayDownOnto(i).intersectObject(mesh, false)[0];
      expect(structuralDiscAt(hit).hole_id).toBe(`H${i}`);
    }
  });

  it('outlines only the picked disc', () => {
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs(rows());
    scene.add(group);
    scene.updateMatrixWorld();
    const mesh = discMesh(group);
    const sceneCtx = { scene };
    const hit = rayDownOnto(1).intersectObject(mesh, false)[0];
    const proxy = getStructuralHighlightMesh(sceneCtx, hit);
    expect(proxy.isInstancedMesh).toBeFalsy();
    scene.updateMatrixWorld(); // as the renderer does before drawing
    expect(new THREE.Vector3().setFromMatrixPosition(proxy.matrixWorld).x).toBeCloseTo(500020, 6);
    expect(getStructuralHighlightMesh(sceneCtx, hit)).toBe(proxy); // reused
  });

  it('picks and selects through the scene handlers', () => {
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs(rows());
    scene.add(group);
    scene.updateMatrixWorld();
    const selected = [];
    const sceneCtx = {
      scene,
      blocks: [],
      drillMeshes: [],
      structuralMeshes: [discMesh(group)],
      selectables: [discMesh(group)],
      raycaster: rayDownOnto(2),
      _outlinePass: { selectedObjects: [] },
      drillholeLayer: null,
    };
    Object.defineProperty(sceneCtx._outlinePass, 'selectedObjects', {
      get() { return selected; },
      set(v) { selected.splice(0, selected.length, ...v); },
    });
    const hit = pickScene(sceneCtx);
    expect(hit).toMatchObject({ type: 'structure', hole_id: 'H2', structure_type: 'joint', depth: 12 });
    expect(hit.structures).toBeUndefined();
    updateSelectionFromPointer(sceneCtx);
    expect(selected).toHaveLength(1);
    expect(selected[0]).toBe(sceneCtx._structuralHighlightMesh);
    // Clearing the discs clears the outline and removes the proxy.
    sceneCtx.structuralGroup = group;
    clearStructuralDiscs(sceneCtx);
    expect(selected).toHaveLength(0);
    expect(sceneCtx._structuralHighlightMesh).toBeNull();
    expect(scene.children).toHaveLength(0);
  });

  it('splits the discs around another transparent layer, as separate meshes sorted', () => {
    // Discs at x = 500000, 500020, 500040 seen from the east; a transparent
    // overlay (no depth writes, like a raster) stands between the first two.
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs(rows());
    scene.add(group);
    const overlay = new THREE.Mesh(
      new THREE.PlaneGeometry(500, 500),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    );
    overlay.position.set(500010, 6500000, 300);
    overlay.rotation.y = Math.PI / 2;
    scene.add(overlay);
    scene.updateMatrixWorld();
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(500200, 6500000, 300);
    camera.lookAt(500000, 6500000, 300);
    camera.updateMatrixWorld();
    const sceneCtx = { scene, camera, structuralGroup: group, structuralMeshes: [discMesh(group)], blocks: [], drillMeshes: [] };
    updateStructuralDiscsFrame(sceneCtx);
    const runs = runsOf(group);
    expect(runs).toHaveLength(2);
    expect(runs.map((m) => m.userData.order)).toEqual([[0], [1, 2]]);
    // three.js's sort keys put the overlay between the runs.
    const projScreen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const key = (object, centre) => new THREE.Vector4(centre.x, centre.y, centre.z, 1)
      .applyMatrix4(object.matrixWorld).applyMatrix4(projScreen).z;
    const [far, near] = runs.map((m) => key(m, m.boundingSphere.center));
    const between = key(overlay, overlay.geometry.boundingSphere.center);
    expect(far).toBeGreaterThan(between);
    expect(near).toBeLessThan(between);
    // Each run's sphere still holds its discs, and picks resolve per run.
    // Picking through the primary reaches every run.
    for (let i = 0; i < 3; i += 1) {
      const hit = rayDownOnto(i).intersectObject(discMesh(group), false)[0];
      expect(structuralDiscAt(hit).hole_id).toBe(`H${i}`);
    }
    expect(sceneCtx.structuralMeshes).toEqual([discMesh(group)]);
    // Without the overlay, the discs are one run again.
    // Without the overlay, the discs are one run again and the extra run
    // mesh is released.
    const extra = runs[1];
    let released = 0;
    extra.addEventListener('dispose', () => { released += 1; });
    overlay.visible = false;
    updateStructuralDiscsFrame(sceneCtx);
    expect(runsOf(group)).toHaveLength(1);
    expect(extra.parent).toBeNull();
    expect(released).toBe(1);
    expect(discMesh(group).userData.order).toEqual([0, 1, 2]);
  });

  // Discs at x = 500000 + 20i seen from the east, and a transparent overlay.
  function eastView(count = 3) {
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs(rows(count));
    scene.add(group);
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(500000 + count * 20 + 200, 6500000, 300);
    camera.lookAt(500000, 6500000, 300);
    const sceneCtx = { scene, camera, structuralGroup: group, structuralMeshes: [discMesh(group)], blocks: [], drillMeshes: [] };
    const overlay = () => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      mesh.rotation.y = Math.PI / 2;
      scene.add(mesh);
      return mesh;
    };
    return { scene, group, camera, sceneCtx, overlay };
  }

  it('splits at a layer moved since the last render', () => {
    const { sceneCtx, overlay } = eastView();
    const o = overlay();
    o.position.set(499000, 6500000, 300); // beyond every disc
    sceneCtx.scene.updateMatrixWorld();
    updateStructuralDiscsFrame(sceneCtx);
    expect(runsOf(sceneCtx.structuralGroup)).toHaveLength(1);
    o.position.x = 500010; // moved, world matrix not yet updated
    updateStructuralDiscsFrame(sceneCtx);
    expect(runsOf(sceneCtx.structuralGroup).map((m) => m.userData.order)).toEqual([[0], [1, 2]]);
  });

  it('gives each extra run only the room it needs', () => {
    const { sceneCtx, overlay } = eastView(100);
    // Layers between every pair of discs: 100 runs.
    for (let i = 0; i < 99; i += 1) overlay().position.set(500010 + i * 20, 6500000, 300);
    updateStructuralDiscsFrame(sceneCtx);
    const runs = runsOf(sceneCtx.structuralGroup);
    expect(runs).toHaveLength(100);
    const instances = runs.reduce((sum, m) => sum + m.instanceMatrix.count, 0);
    expect(instances).toBeLessThanOrEqual(2 * 100 + 99);
  });

  it('keeps disc meshes cloneable and serialisable after sorting', () => {
    const { scene, group, sceneCtx, overlay } = eastView();
    overlay().position.set(500010, 6500000, 300);
    updateStructuralDiscsFrame(sceneCtx);
    expect(() => JSON.stringify(scene.toJSON())).not.toThrow();
    const copy = group.clone();
    const copyPrimary = copy.children.find((c) => c.userData.isStructuralDiscs && !c.userData.isStructuralDiscRun);
    // The copy sorts from its own instances.
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(499800, 6500000, 300);
    camera.lookAt(500100, 6500000, 300);
    sortStructuralDiscs(copyPrimary, camera);
    expect(copyPrimary.userData.order).toEqual([2, 1, 0]);
    copy.updateMatrixWorld();
    const hit = rayDownOnto(1).intersectObject(copyPrimary, false)[0];
    expect(structuralDiscAt(hit).hole_id).toBe('H1');
  });

  it('breaks depth ties with a layer by creation order, as three.js does', () => {
    // Orthographic plan view: discs at z 0, 10, 20 and a raster made after
    // them at z 10 tie with the middle disc, which is older, so draws first.
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs([0, 10, 20].map((z, i) => ({ x: 0, y: 0, z, dip: 0, azimuth: 0, hole_id: `Z${i}` })));
    scene.add(group);
    const raster = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    raster.position.z = 10;
    scene.add(raster);
    const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 1000);
    camera.position.set(0, 0, 500);
    const sceneCtx = { scene, camera, structuralGroup: group, structuralMeshes: [discMesh(group)], blocks: [], drillMeshes: [] };
    updateStructuralDiscsFrame(sceneCtx);
    expect(runsOf(group).map((m) => m.userData.order)).toEqual([[0, 1], [2]]);
    scene.updateMatrixWorld();
    expect(drawOrder([...runsOf(group), raster], camera)).toEqual([discMesh(group), raster, runsOf(group)[1]]);
  });

  it('keeps tied runs in creation order though run meshes are newer', () => {
    // Discs at z 0, 10, 20 from above; overlays made after them at z 5 and
    // 10. Separate disc meshes drew: disc 0, overlay 5, disc 1 (older than
    // overlay 10), overlay 10, disc 2.
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs([0, 10, 20].map((z, i) => ({ x: 0, y: 0, z, dip: 0, azimuth: 0, hole_id: `Z${i}` })));
    scene.add(group);
    const overlay = (z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      m.position.z = z;
      scene.add(m);
      return m;
    };
    const o5 = overlay(5);
    const o10 = overlay(10);
    const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 1000);
    camera.position.set(0, 0, 500);
    const sceneCtx = { scene, camera, structuralGroup: group, structuralMeshes: [discMesh(group)], blocks: [], drillMeshes: [] };
    updateStructuralDiscsFrame(sceneCtx);
    scene.updateMatrixWorld();
    const runs = runsOf(group);
    expect(runs.map((m) => m.userData.order)).toEqual([[0], [1], [2]]);
    expect(drawOrder([...runs, o5, o10], camera)).toEqual([runs[0], o5, runs[1], o10, runs[2]]);
  });

  it('splits only at layers in the same render-order bucket', () => {
    const { sceneCtx, overlay } = eastView();
    const late = overlay();
    late.position.set(500010, 6500000, 300);
    late.renderOrder = 999; // drawn after every default-order object
    updateStructuralDiscsFrame(sceneCtx);
    expect(runsOf(sceneCtx.structuralGroup)).toHaveLength(1);
  });

  it('leaves an explicit selectable list alone when runs change', () => {
    const { sceneCtx, overlay } = eastView();
    sceneCtx.selectables = []; // selection turned off by the host
    overlay().position.set(500010, 6500000, 300);
    updateStructuralDiscsFrame(sceneCtx);
    expect(runsOf(sceneCtx.structuralGroup)).toHaveLength(2);
    expect(sceneCtx.selectables).toEqual([]);
  });

  it('restores the face-pass shader after a JSON round trip', async () => {
    const { scene, sceneCtx, overlay } = eastView();
    overlay().position.set(500010, 6500000, 300);
    updateStructuralDiscsFrame(sceneCtx);
    const loaded = new THREE.ObjectLoader().parse(JSON.parse(JSON.stringify(scene.toJSON())));
    let primary = null;
    loaded.traverse((o) => { if (o.isInstancedMesh && o.userData.isStructuralDiscs && !o.userData.isStructuralDiscRun) primary = o; });
    expect(primary.material.customProgramCacheKey()).not.toBe('baselode-structural-discs');
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(499800, 6500000, 300);
    camera.lookAt(500100, 6500000, 300);
    sortStructuralDiscs(primary, camera);
    expect(primary.material.customProgramCacheKey()).toBe('baselode-structural-discs');
    expect(primary.userData.order).toEqual([2, 1, 0]);
    loaded.updateMatrixWorld();
    const hit = rayDownOnto(1).intersectObject(primary, false)[0];
    expect(structuralDiscAt(hit).hole_id).toBe('H1');
  });

  it('hides the selection outline with the discs', () => {
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs(rows());
    scene.add(group);
    scene.updateMatrixWorld();
    const sceneCtx = { scene, structuralGroup: group };
    const proxy = getStructuralHighlightMesh(sceneCtx, rayDownOnto(0).intersectObject(discMesh(group), false)[0]);
    expect(proxy.parent).toBe(group);
    setStructuralDiscsVisible(sceneCtx, false);
    let shown = true;
    proxy.traverseAncestors((a) => { if (!a.visible) shown = false; });
    expect(shown).toBe(false);
  });

  it('releases the instance buffers when the discs are cleared', () => {
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs(rows());
    scene.add(group);
    let disposed = 0;
    discMesh(group).addEventListener('dispose', () => { disposed += 1; });
    const sceneCtx = { scene, structuralGroup: group, structuralMeshes: [discMesh(group)], blocks: [], drillMeshes: [] };
    clearStructuralDiscs(sceneCtx);
    expect(disposed).toBe(1);
  });

  it('sorts each frame only while the discs are shown', () => {
    const group = buildStructuralDiscs(rows());
    const mesh = discMesh(group);
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(499800, 6500000, 300);
    camera.lookAt(500100, 6500000, 300);
    const sceneCtx = { structuralGroup: group, structuralMeshes: [mesh], camera, blocks: [], drillMeshes: [] };
    group.visible = false;
    updateStructuralDiscsFrame(sceneCtx);
    expect(Array.from(mesh.userData.order)).toEqual([0, 1, 2]);
    group.visible = true;
    updateStructuralDiscsFrame(sceneCtx);
    expect(Array.from(mesh.userData.order)).toEqual([2, 1, 0]);
  });
});
