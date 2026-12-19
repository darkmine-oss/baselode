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

function discMesh(group) {
  expect(group.children).toHaveLength(1);
  return group.children[0];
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
    // Hidden discs (their group hidden) are neither picked nor outlined.
    group.visible = false;
    expect(pickScene(sceneCtx)).toBeNull();
    updateSelectionFromPointer(sceneCtx);
    expect(selected).toHaveLength(0);
    group.visible = true;
    const hit = pickScene(sceneCtx);
    expect(hit).toMatchObject({ type: 'structure', hole_id: 'H2', structure_type: 'joint', depth: 12 });
    expect(hit.structures).toBeUndefined();
    expect(structuralDiscAt(hit).hole_id).toBe('H2');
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

  // Discs at x = 500000 + 20i seen from the east.
  function eastView(count = 3) {
    const scene = new THREE.Scene();
    const group = buildStructuralDiscs(rows(count));
    scene.add(group);
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(500000 + count * 20 + 200, 6500000, 300);
    camera.lookAt(500000, 6500000, 300);
    const sceneCtx = { scene, camera, structuralGroup: group, structuralMeshes: [discMesh(group)], blocks: [], drillMeshes: [] };
    return { scene, group, camera, sceneCtx };
  }

  it('stays one draw with another transparent layer between the discs', () => {
    const { scene, group, sceneCtx } = eastView();
    const overlay = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    overlay.rotation.y = Math.PI / 2;
    overlay.position.set(500010, 6500000, 300);
    scene.add(overlay);
    updateStructuralDiscsFrame(sceneCtx);
    expect(group.children).toHaveLength(1);
    expect(discMesh(group).userData.order).toEqual([0, 1, 2]);
    expect(sceneCtx.structuralMeshes).toEqual([discMesh(group)]);
  });

  it('keeps disc meshes cloneable and serialisable after sorting', () => {
    const { scene, group, sceneCtx } = eastView();
    updateStructuralDiscsFrame(sceneCtx);
    expect(() => JSON.stringify(scene.toJSON())).not.toThrow();
    const copy = discMesh(group.clone());
    // The copy sorts from its own instances.
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(499800, 6500000, 300);
    camera.lookAt(500100, 6500000, 300);
    sortStructuralDiscs(copy, camera);
    expect(copy.userData.order).toEqual([2, 1, 0]);
    copy.updateMatrixWorld();
    const hit = rayDownOnto(1).intersectObject(copy, false)[0];
    expect(structuralDiscAt(hit).hole_id).toBe('H1');
  });

  it('restores the face-pass shader after a JSON round trip', () => {
    const { scene, sceneCtx } = eastView();
    updateStructuralDiscsFrame(sceneCtx);
    const loaded = new THREE.ObjectLoader().parse(JSON.parse(JSON.stringify(scene.toJSON())));
    let mesh = null;
    loaded.traverse((o) => { if (o.isInstancedMesh && o.userData.isStructuralDiscs) mesh = o; });
    expect(mesh.material.customProgramCacheKey()).not.toBe('baselode-structural-discs');
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(499800, 6500000, 300);
    camera.lookAt(500100, 6500000, 300);
    sortStructuralDiscs(mesh, camera);
    expect(mesh.material.customProgramCacheKey()).toBe('baselode-structural-discs');
    expect(mesh.userData.order).toEqual([2, 1, 0]);
    loaded.updateMatrixWorld();
    const hit = rayDownOnto(1).intersectObject(mesh, false)[0];
    expect(structuralDiscAt(hit).hole_id).toBe('H1');
  });

  it('keeps a saved hit on its disc after the discs are re-sorted', () => {
    const { group, camera } = eastView();
    const mesh = discMesh(group);
    sortStructuralDiscs(mesh, camera);
    mesh.updateMatrixWorld();
    const hit = rayDownOnto(0).intersectObject(mesh, false)[0];
    expect(structuralDiscAt(hit).hole_id).toBe('H0');
    const other = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    other.position.set(499800, 6500000, 300);
    other.lookAt(500100, 6500000, 300);
    expect(sortStructuralDiscs(mesh, other)).toBe(true);
    expect(structuralDiscAt(hit).hole_id).toBe('H0');
  });

  it('gives the selected outline the measurement of its disc', () => {
    const { scene, group } = eastView();
    scene.updateMatrixWorld();
    const sceneCtx = {};
    const mesh = discMesh(group);
    for (const i of [0, 2]) {
      const hit = rayDownOnto(i).intersectObject(mesh, false)[0];
      const proxy = getStructuralHighlightMesh(sceneCtx, hit);
      expect(proxy.userData).toMatchObject({ type: 'structure', hole_id: `H${i}`, isStructuralHighlight: true });
    }
  });

  it('sorts back to front with a reversed depth buffer', () => {
    const { group } = eastView();
    const mesh = discMesh(group);
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(499800, 6500000, 300);
    camera.lookAt(500100, 6500000, 300);
    camera._reversedDepth = true; // as WebGLRenderer sets it with reversedDepthBuffer
    camera.updateProjectionMatrix();
    expect(camera.reversedDepth).toBe(true);
    sortStructuralDiscs(mesh, camera);
    expect(mesh.userData.order).toEqual([2, 1, 0]);
  });

  it('reports each crossing of a disc once', () => {
    const { group } = eastView();
    const mesh = discMesh(group);
    mesh.updateMatrixWorld();
    // Off-centre, straight down through disc 0: enters the top, leaves the bottom.
    const ray = new THREE.Raycaster(new THREE.Vector3(500001, 6500001, 1000), new THREE.Vector3(0, 0, -1));
    const hits = ray.intersectObject(mesh, false);
    expect(hits).toHaveLength(2);
    expect(hits.every((h) => structuralDiscAt(h).hole_id === 'H0')).toBe(true);
  });

  it('outlines a saved hit\'s own disc after the discs are re-sorted', () => {
    const { group, camera } = eastView();
    const mesh = discMesh(group);
    sortStructuralDiscs(mesh, camera);
    mesh.updateMatrixWorld();
    const hit = rayDownOnto(0).intersectObject(mesh, false)[0];
    const other = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    other.position.set(499800, 6500000, 300);
    other.lookAt(500100, 6500000, 300);
    expect(sortStructuralDiscs(mesh, other)).toBe(true);
    const proxy = getStructuralHighlightMesh({}, hit);
    group.updateMatrixWorld();
    const at = new THREE.Vector3().setFromMatrixPosition(proxy.matrixWorld);
    expect(at.x).toBeCloseTo(500000, 3);
    expect(proxy.userData.hole_id).toBe('H0');
  });

  it('keeps a manually set disc mesh matrix when a disc is selected', () => {
    const { group } = eastView();
    const mesh = discMesh(group);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeTranslation(500000, 6500000, 400); // raised 100
    group.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(500000, 6500000, 1000), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(mesh, false)[0];
    const proxy = getStructuralHighlightMesh({}, hit);
    expect(mesh.matrix.elements[14]).toBe(400);
    group.updateMatrixWorld();
    expect(new THREE.Vector3().setFromMatrixPosition(proxy.matrixWorld).z).toBeCloseTo(400, 3);
  });

  it('leaves the outline copy out of raycasts', () => {
    const { group } = eastView();
    group.updateMatrixWorld();
    const before = rayDownOnto(0).intersectObject(group, true).length;
    getStructuralHighlightMesh({}, rayDownOnto(0).intersectObject(discMesh(group), false)[0]);
    group.updateMatrixWorld();
    expect(rayDownOnto(0).intersectObject(group, true)).toHaveLength(before);
  });

  it('picks a clone like the original before its first sort', () => {
    const { group, camera } = eastView();
    sortStructuralDiscs(discMesh(group), camera);
    const copy = discMesh(group.clone());
    copy.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(500001, 6500001, 1000), new THREE.Vector3(0, 0, -1));
    const hits = ray.intersectObject(copy, false);
    expect(hits).toHaveLength(2);
    const other = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    other.position.set(499800, 6500000, 300);
    other.lookAt(500100, 6500000, 300);
    expect(sortStructuralDiscs(copy, other)).toBe(true);
    expect(structuralDiscAt(hits[0]).hole_id).toBe('H0');
  });

  it('keeps instance edits when the discs are re-sorted', () => {
    const { group, camera } = eastView();
    const mesh = discMesh(group);
    sortStructuralDiscs(mesh, camera);
    // Recolour measurement 0 and raise it 50, wherever it sits.
    const slot = mesh.userData.order.indexOf(0);
    mesh.setColorAt(slot, new THREE.Color(0x123456));
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(slot, m);
    m.elements[14] += 50;
    mesh.setMatrixAt(slot, m);
    const other = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    other.position.set(499800, 6500000, 300);
    other.lookAt(500100, 6500000, 300);
    expect(sortStructuralDiscs(mesh, other)).toBe(true);
    const now = mesh.userData.order.indexOf(0);
    expect(now).not.toBe(slot);
    const c = new THREE.Color();
    mesh.getColorAt(now, c);
    expect(c.getHex()).toBe(0x123456);
    mesh.getMatrixAt(now, m);
    expect(m.elements[14]).toBe(50);
  });

  // Off-centre down through disc 0, avoiding the cap's shared centre vertex.
  const offCentre = () => new THREE.Raycaster(new THREE.Vector3(500001, 6500001, 1000), new THREE.Vector3(0, 0, -1));

  it('keeps cloned and reloaded outline copies out of raycasts', () => {
    const { scene, group, camera } = eastView();
    scene.updateMatrixWorld();
    const sceneCtx = {};
    getStructuralHighlightMesh(sceneCtx, offCentre().intersectObject(discMesh(group), false)[0]);
    const copy = group.clone();
    copy.updateMatrixWorld();
    expect(offCentre().intersectObject(copy, true)).toHaveLength(2);
    const loaded = new THREE.ObjectLoader().parse(JSON.parse(JSON.stringify(group.toJSON())));
    let mesh = null;
    loaded.traverse((o) => { if (o.isInstancedMesh) mesh = o; });
    sortStructuralDiscs(mesh, camera);
    loaded.updateMatrixWorld();
    expect(offCentre().intersectObject(loaded, true)).toHaveLength(2);
  });

  it('draws the outline copy only while it is selected', () => {
    const { scene, group, camera } = eastView();
    scene.updateMatrixWorld();
    const sceneCtx = { scene, camera, structuralGroup: group, _selectedObject: null };
    const proxy = getStructuralHighlightMesh(sceneCtx, offCentre().intersectObject(discMesh(group), false)[0]);
    sceneCtx._selectedObject = proxy;
    updateStructuralDiscsFrame(sceneCtx);
    expect(proxy.visible).toBe(true);
    sceneCtx._selectedObject = null;
    updateStructuralDiscsFrame(sceneCtx);
    expect(proxy.visible).toBe(false);
  });

  it('keeps the outline on its disc when the disc mesh moves', () => {
    const { scene, group } = eastView();
    scene.updateMatrixWorld();
    const mesh = discMesh(group);
    const sceneCtx = { scene, camera: new THREE.PerspectiveCamera(), structuralGroup: group };
    const proxy = getStructuralHighlightMesh(sceneCtx, offCentre().intersectObject(mesh, false)[0]);
    sceneCtx._selectedObject = proxy;
    mesh.position.z += 100;
    updateStructuralDiscsFrame(sceneCtx);
    scene.updateMatrixWorld();
    const at = new THREE.Vector3().setFromMatrixPosition(proxy.matrixWorld);
    expect(at.x).toBeCloseTo(500000, 3);
    expect(at.z).toBeCloseTo(400, 3);
  });

  it('keeps the outline copy outside the disc mesh, which the outline pass hides', () => {
    const { scene, group } = eastView();
    scene.updateMatrixWorld();
    const mesh = discMesh(group);
    const proxy = getStructuralHighlightMesh({}, offCentre().intersectObject(mesh, false)[0]);
    let underDiscs = false;
    proxy.traverseAncestors((a) => { if (a === mesh) underDiscs = true; });
    expect(underDiscs).toBe(false);
  });

  const westCamera = () => {
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e7);
    camera.position.set(499800, 6500000, 300);
    camera.lookAt(500100, 6500000, 300);
    return camera;
  };

  it('keeps each serialised copy\'s draw order its own', () => {
    const { group, camera } = eastView();
    const mesh = discMesh(group);
    sortStructuralDiscs(mesh, camera);
    const loaded = new THREE.ObjectLoader().parse(group.toJSON());
    let copy = null;
    loaded.traverse((o) => { if (o.isInstancedMesh) copy = o; });
    expect(sortStructuralDiscs(copy, westCamera())).toBe(true);
    expect(mesh.userData.order).toEqual([0, 1, 2]);
    group.updateMatrixWorld();
    expect(structuralDiscAt(offCentre().intersectObject(mesh, false)[0]).hole_id).toBe('H0');
  });

  it('sorts only the instances in use', () => {
    const { group, camera } = eastView();
    const mesh = discMesh(group);
    sortStructuralDiscs(mesh, camera);
    mesh.count = 1;
    sortStructuralDiscs(mesh, westCamera());
    expect(mesh.userData.order).toEqual([0, 1, 2]);
    group.updateMatrixWorld();
    expect(structuralDiscAt(offCentre().intersectObject(mesh, false)[0]).hole_id).toBe('H0');
  });

  it('uploads the whole buffers after a re-sort, not a pending partial range', () => {
    const { group, camera } = eastView();
    const mesh = discMesh(group);
    sortStructuralDiscs(mesh, camera);
    mesh.instanceMatrix.addUpdateRange(0, 16);
    mesh.instanceColor.addUpdateRange(0, 3);
    expect(sortStructuralDiscs(mesh, westCamera())).toBe(true);
    expect(mesh.instanceMatrix.updateRanges).toHaveLength(0);
    expect(mesh.instanceColor.updateRanges).toHaveLength(0);
  });

  it('picks a disc moved by an instance edit after the next sort', () => {
    const { group, camera } = eastView();
    const mesh = discMesh(group);
    sortStructuralDiscs(mesh, camera);
    // Move measurement 0 to x + 100 (local), beyond the built bounds.
    const slot = mesh.userData.order.indexOf(0);
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(slot, m);
    m.elements[12] += 100;
    mesh.setMatrixAt(slot, m);
    mesh.instanceMatrix.needsUpdate = true;
    sortStructuralDiscs(mesh, camera);
    group.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(500101, 6500001, 1000), new THREE.Vector3(0, 0, -1));
    expect(structuralDiscAt(ray.intersectObject(mesh, false)[0])?.hole_id).toBe('H0');
  });

  it('hides the outline when its disc is no longer drawn', () => {
    const { scene, group, camera } = eastView();
    scene.updateMatrixWorld();
    const mesh = discMesh(group);
    const sceneCtx = { scene, camera, structuralGroup: group };
    const ray = new THREE.Raycaster(new THREE.Vector3(500041, 6500001, 1000), new THREE.Vector3(0, 0, -1));
    const proxy = getStructuralHighlightMesh(sceneCtx, ray.intersectObject(mesh, false)[0]); // disc 2
    sceneCtx._selectedObject = proxy;
    updateStructuralDiscsFrame(sceneCtx);
    expect(proxy.visible).toBe(true);
    mesh.count = 1;
    updateStructuralDiscsFrame(sceneCtx);
    expect(proxy.visible).toBe(false);
    mesh.count = 3;
    mesh.visible = false;
    updateStructuralDiscsFrame(sceneCtx);
    expect(proxy.visible).toBe(false);
  });

  it('finds no measurement on unrelated objects', () => {
    const plain = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    expect(structuralDiscAt({ object: plain })).toBeNull();
    plain.userData = { type: 'structure', hole_id: 'X' };
    expect(structuralDiscAt({ object: plain }).hole_id).toBe('X');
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
