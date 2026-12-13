/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_HOLE_LABEL_TEXTURES,
  buildHoleLabels,
  disposeAnnotationGroup,
  updateLabelSprites,
} from '../src/viz/drillholeAnnotations.js';

// Holes on a 100 m grid, collars at z = 0.
function gridHoles(count, spacing = 100) {
  const width = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, i) => ({
    id: `H${i}`,
    index: i,
    collar: new THREE.Vector3((i % width) * spacing, Math.floor(i / width) * spacing, 0),
  }));
}

function drawnTextures(group) {
  return group.children.filter((s) => s.material.map).map((s) => s.material.map);
}

describe('hole labels', () => {
  // One 2D context for every canvas: sceneSprites keeps its measuring
  // context between tests, so the counters live here and reset per test.
  let canvases; // labels drawn
  let measured; // label widths measured
  const context = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textBaseline: '',
    measureText: (text) => { measured += 1; return { width: String(text).length * 6 }; },
    scale() {}, beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
    closePath() {}, fill() {}, stroke() {},
    fillText() { canvases += 1; },
  };
  beforeEach(() => {
    canvases = 0;
    measured = 0;
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => context }),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('draws no label text while the labels have not been shown', () => {
    const group = buildHoleLabels(gridHoles(50000), [], { lift: 5 });
    expect(group.children).toHaveLength(50000);
    expect(canvases).toBe(0);
    expect(group.children.every((s) => !s.visible && !s.material.map)).toBe(true);
    expect(new Set(group.children.map((s) => s.material)).size).toBe(1); // one shared, never-drawn material
    group.visible = false; // hidden labels are never drawn
    updateLabelSprites(group, new THREE.PerspectiveCamera(), 800);
    expect(canvases).toBe(0);
  });

  it('draws a label only when it is first shown, then reuses it', () => {
    const group = buildHoleLabels(gridHoles(400), [], { lift: 5 });
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e6);
    camera.position.set(-300, -300, 400); // looking across the grid
    camera.lookAt(800, 800, 0);
    updateLabelSprites(group, camera, 800, { pixelHeight: 18, fadeStart: 1000, fadeEnd: 1600 });
    const shown = group.children.filter((s) => s.visible);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(400);
    expect(canvases).toBe(shown.length);
    expect(shown.every((s) => s.material.map && s.userData.aspect > 0 && s.scale.y > 0)).toBe(true);
    expect(group.children.filter((s) => !s.visible).every((s) => !s.material.map)).toBe(true);
    // Labels between fadeStart and fadeEnd fade as before.
    const faded = shown.filter((s) => s.material.opacity < 1);
    expect(faded.length).toBeGreaterThan(0);
    updateLabelSprites(group, camera, 800, { pixelHeight: 18, fadeStart: 1000, fadeEnd: 1600 });
    expect(canvases).toBe(shown.length);
  });

  it('leaves labels out of view out of the limit', () => {
    // 1024 holes behind the camera, nearer than the one hole in view.
    const holes = [
      ...Array.from({ length: 1024 }, (_, i) => ({ id: `B${i}`, index: i, collar: new THREE.Vector3(-10 - (i % 32) * 20, Math.floor(i / 32) * 20 - 320, 0) })),
      { id: 'A', index: 1024, collar: new THREE.Vector3(5000, 0, 0) },
    ];
    const group = buildHoleLabels(holes, [], { lift: 5 });
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e6);
    camera.position.set(0, 0, 50);
    camera.lookAt(5000, 0, 0);
    updateLabelSprites(group, camera, 800);
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['A']);
    expect(canvases).toBe(1);
  });

  it('leaves labels wholly off screen out of the limit', () => {
    // An 800 px square view: an 18 px label at y = 1.2 (off screen, nearer
    // the camera's axis) and one at (0.9, 0.9) on screen, on one depth plane.
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    const holes = [
      { id: 'off', index: 0, collar: new THREE.Vector3(0, 120, 0) },
      { id: 'on', index: 1, collar: new THREE.Vector3(90, 90, 0) },
    ];
    const group = buildHoleLabels(holes, [], { lift: 0 });
    updateLabelSprites(group, camera, 800, { maxLabels: 1 });
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['on']);
    // A label straddling the edge still counts.
    const edge = buildHoleLabels([{ id: 'edge', index: 0, collar: new THREE.Vector3(0, 101, 0) }], [], { lift: 0 });
    updateLabelSprites(edge, camera, 800, { maxLabels: 1 });
    expect(edge.children[0].visible).toBe(true);
  });

  it('leaves labels cut away by section planes out of the limit', () => {
    // 1024 nearer holes at x < 0 are cut away by a section keeping x >= 0;
    // at 20 units or more from it no part of their labels (about 15 units
    // wide) survives.
    const holes = [
      ...Array.from({ length: 1024 }, (_, i) => ({ id: `C${i}`, index: i, collar: new THREE.Vector3(-20 - (i % 32), Math.floor(i / 32) - 16, 0) })),
      { id: 'kept', index: 1024, collar: new THREE.Vector3(60, 0, 0) },
    ];
    const group = buildHoleLabels(holes, [], { lift: 0 });
    group.position.set(1000, 0, 0); // planes are in world space
    const camera = new THREE.OrthographicCamera(-200, 200, 200, -200, 1, 1e6);
    camera.position.set(980, 0, 500);
    const keepEast = new THREE.Plane(new THREE.Vector3(1, 0, 0), -1000); // world x >= 1000
    updateLabelSprites(group, camera, 800, { clippingPlanes: [keepEast] });
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['kept']);
    updateLabelSprites(group, camera, 800, { clippingPlanes: [keepEast], clipIntersection: true });
    expect(group.children.filter((s) => s.visible)).toHaveLength(1);
    updateLabelSprites(group, camera, 800);
    expect(group.children.filter((s) => s.visible)).toHaveLength(1024);
  });

  it('measures a label with its anchor off screen before counting it', () => {
    // 800 px over -100..100 world units: an 18 px label is 4.5 units high.
    // "ABCDEFGHIJ" measures 6 px a character (70 px with padding, 15 units
    // wide): at x = 109 its left edge is at 101.5, wholly off screen (a
    // length-based estimate reached 99.7); at x = 100.4 it is partly on.
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    const at = (x) => buildHoleLabels([
      { id: 'ABCDEFGHIJ', index: 0, collar: new THREE.Vector3(x, 0, 0) },
      { id: 'on', index: 1, collar: new THREE.Vector3(95, 95, 0) },
    ], [], { lift: 0 });
    const edge = at(109);
    updateLabelSprites(edge, camera, 800, { maxLabels: 1 });
    expect(edge.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['on']);
    const partly = at(100.4);
    updateLabelSprites(partly, camera, 800, { maxLabels: 1 });
    expect(partly.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['ABCDEFGHIJ']);
  });

  it('shows only labels that three.js would draw', () => {
    // Every label shown passes three.js's own sprite culling at its drawn
    // scale, so none takes a slot that the renderer then drops.
    const group = buildHoleLabels(gridHoles(400, 37), [], { lift: 5 });
    group.position.set(50, -20, 0);
    const views = [
      [new THREE.PerspectiveCamera(40, 1.5, 1, 1e6), [300, -200, 120], [200, 300, 0]],
      [new THREE.PerspectiveCamera(60, 0.8, 1, 1e6), [-50, -50, 30], [500, 500, 0]],
      [new THREE.OrthographicCamera(-150, 150, 100, -100, 1, 1e6), [400, 300, 500], [400, 300, 0]],
    ];
    let shownTotal = 0;
    for (const [camera, from, to] of views) {
      camera.position.set(...from);
      camera.lookAt(...to);
      updateLabelSprites(group, camera, 600);
      group.updateMatrixWorld(true);
      camera.updateMatrixWorld();
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      const shown = group.children.filter((s) => s.visible);
      shownTotal += shown.length;
      expect(shown.filter((s) => !frustum.intersectsSprite(s)).map((s) => s.userData.holeId)).toEqual([]);
    }
    expect(shownTotal).toBeGreaterThan(0);
  });

  it('never measures labels that have faded out', () => {
    // 2000 labels beside the view, all beyond fadeEnd.
    const holes = Array.from({ length: 2000 }, (_, i) => ({ id: `F${i}`, index: i, collar: new THREE.Vector3(5000 + i, 0, 0) }));
    const group = buildHoleLabels(holes, [], { lift: 0 });
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e6);
    camera.position.set(0, -10, 0);
    camera.lookAt(0, 0, 0);
    updateLabelSprites(group, camera, 800, { fadeStart: 100, fadeEnd: 200 });
    expect(measured).toBe(0);
  });

  it('keeps the nearest label at the fade boundary', () => {
    const holes = [
      { id: 'near', index: 0, collar: new THREE.Vector3(0, 0, -1) },
      { id: 'far', index: 1, collar: new THREE.Vector3(0, 0, -3172) },
    ];
    const group = buildHoleLabels(holes, [], { lift: 0 });
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1e6);
    updateLabelSprites(group, camera, 800, { fadeStart: 1800, fadeEnd: 3200, maxLabels: 1 });
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['near']);
  });

  it('sizes labels on screen with the camera zoom', () => {
    // Perspective zoom 2 doubles an 18 px label to 36 px: an anchor just
    // above the top edge still shows its lower half.
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e6);
    camera.zoom = 2;
    camera.updateProjectionMatrix();
    camera.position.set(0, 0, 100);
    const halfView = 100 * Math.tan(THREE.MathUtils.degToRad(20)) / 2;
    const group = buildHoleLabels([{ id: 'top', index: 0, collar: new THREE.Vector3(0, halfView * 1.03, 0) }], [], { lift: 0 });
    updateLabelSprites(group, camera, 800);
    expect(group.children[0].visible).toBe(true);
  });

  it('keeps a label only if its on-screen part survives the slice', () => {
    // Plan-like view along (1, 1, 0) with z up, 200 units across; a slice
    // keeps 0 <= x <= 50. The label at (1, -144, 0) straddles the right
    // edge, but all of it on screen has x < 0.
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.up.set(0, 0, 1);
    camera.position.set(-350, -350, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const slice = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0), new THREE.Plane(new THREE.Vector3(-1, 0, 0), 50)];
    const group = buildHoleLabels([
      { id: 'cut', index: 0, collar: new THREE.Vector3(1, -144, 0) },
      { id: 'kept', index: 1, collar: new THREE.Vector3(10, 10, 0) },
    ], [], { lift: 0 });
    updateLabelSprites(group, camera, 800, { maxLabels: 1, clippingPlanes: slice });
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['kept']);
  });

  it('measures no label the sections cut far away', () => {
    const holes = Array.from({ length: 2000 }, (_, i) => ({ id: `S${i}`, index: i, collar: new THREE.Vector3(-3000 - i, 0, 0) }));
    const group = buildHoleLabels(holes, [], { lift: 0 });
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(-2900, 0, 500);
    updateLabelSprites(group, camera, 800, { clippingPlanes: [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)] });
    expect(measured).toBe(0);
    expect(group.children.filter((s) => s.visible)).toHaveLength(0);
  });

  it('never holds more label textures than the limit, even while switching', () => {
    const group = buildHoleLabels(gridHoles(400), [], { lift: 5 });
    const camera = new THREE.OrthographicCamera(-200, 200, 200, -200, 1, 1e6);
    let live = 0;
    let peak = 0;
    const dispose = THREE.Texture.prototype.dispose;
    const fillText = context.fillText;
    THREE.Texture.prototype.dispose = function disposeCounted() { live -= 1; return dispose.call(this); };
    context.fillText = function fillTextCounted() { live += 1; peak = Math.max(peak, live); return fillText.call(this); };
    try {
      for (const x of [0, 1500, 0, 1500]) { // disjoint sets of 10 labels
        camera.position.set(x, x, 1000);
        updateLabelSprites(group, camera, 800, { maxLabels: 10 });
      }
    } finally {
      THREE.Texture.prototype.dispose = dispose;
      context.fillText = fillText;
    }
    expect(peak).toBeLessThanOrEqual(10);
  });

  it('keeps a label lying on a section plane', () => {
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.01, 1e7);
    camera.up.set(0, 0, 1);
    camera.position.set(-141.01, 0, 0);
    camera.lookAt(0, 0, 0);
    const group = buildHoleLabels([{ id: 'on-plane', index: 0, collar: new THREE.Vector3(0, 0, 0) }], [], { lift: 0 });
    updateLabelSprites(group, camera, 800, { clippingPlanes: [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)] });
    expect(group.children[0].visible).toBe(true);
  });

  it('clips the same far from the origin as near it', () => {
    // A section at northing 6,500,000 seen edge-on to the labels: one label
    // 2 m behind it is cut, wherever the project is.
    for (const north of [0, 6500000]) {
      const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
      camera.up.set(0, 0, 1);
      camera.position.set(0, north - 100, 0);
      camera.lookAt(0, north, 0);
      camera.updateMatrixWorld();
      const group = buildHoleLabels([
        { id: 'behind', index: 0, collar: new THREE.Vector3(0, north - 2, 0) },
        { id: 'kept', index: 1, collar: new THREE.Vector3(20, north + 10, 20) },
      ], [], { lift: 0 });
      const section = new THREE.Plane(new THREE.Vector3(0, 1, 0), -north);
      updateLabelSprites(group, camera, 800, { maxLabels: 1, clippingPlanes: [section] });
      expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['kept']);
    }
  });

  it('cuts a label that only touches a section plane', () => {
    // An 18 px label (4.5 units) centred at y = -2.25 ends exactly at the
    // plane keeping y >= 0.
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    const group = buildHoleLabels([
      { id: 'touch', index: 0, collar: new THREE.Vector3(0, -2.25, 0) },
      { id: 'on', index: 1, collar: new THREE.Vector3(90, 90, 0) },
    ], [], { lift: 0 });
    updateLabelSprites(group, camera, 800, { maxLabels: 1, clippingPlanes: [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)] });
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['on']);
  });

  it('ranks labels by their world distance in a moved group', () => {
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(1000, 0, 500);
    const group = buildHoleLabels([
      // Local x = 50 is nearer the camera's x = 1000 only if the group's
      // translation is ignored.
      { id: 'far', index: 0, collar: new THREE.Vector3(50, 0, 0) },
      { id: 'near', index: 1, collar: new THREE.Vector3(0, 0, 0) },
    ], [], { lift: 0 });
    group.position.set(1000, 0, 0);
    updateLabelSprites(group, camera, 800, { maxLabels: 1 });
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['near']);
  });

  it('sizes labels on screen with the group scale', () => {
    // Scaled by 2, an 18 px label is 9 units tall: centred at y = 103 it
    // reaches down to 98.5, on screen.
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    const group = buildHoleLabels([{ id: 'scaled', index: 0, collar: new THREE.Vector3(0, 51.5, 0) }], [], { lift: 0 });
    group.scale.set(2, 2, 2);
    updateLabelSprites(group, camera, 800);
    expect(group.children[0].visible).toBe(true);
  });

  it('uses the camera as its moved parent places it', () => {
    const rig = new THREE.Group();
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    rig.add(camera);
    const group = buildHoleLabels([
      { id: 'old', index: 0, collar: new THREE.Vector3(0, 0, 0) },
      { id: 'new', index: 1, collar: new THREE.Vector3(500, 0, 0) },
    ], [], { lift: 0 });
    updateLabelSprites(group, camera, 800);
    rig.position.x = 500; // moved since the camera's last update
    updateLabelSprites(group, camera, 800);
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['new']);
  });

  it('draws no label under a hidden parent', () => {
    const layer = new THREE.Group();
    const group = buildHoleLabels(gridHoles(100), [], { lift: 5 });
    layer.add(group);
    layer.visible = false;
    const camera = new THREE.OrthographicCamera(-200, 200, 200, -200, 1, 1e6);
    camera.position.set(0, 0, 1000);
    updateLabelSprites(group, camera, 800);
    expect(canvases).toBe(0);
  });

  it('leaves labels on layers the camera does not render out of the limit', () => {
    const holes = [
      ...Array.from({ length: 4 }, (_, i) => ({ id: `M${i}`, index: i, collar: new THREE.Vector3(i, 0, 100) })),
      { id: 'shown', index: 4, collar: new THREE.Vector3(0, 0, 0) },
    ];
    const group = buildHoleLabels(holes, [], { lift: 0 });
    for (const sprite of group.children) if (sprite.userData.holeId !== 'shown') sprite.layers.set(3);
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    updateLabelSprites(group, camera, 800, { maxLabels: 4 });
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['shown']);
    expect(canvases).toBe(1);
  });

  it('measures no label three.js would cull at its widest', () => {
    // Just outside a 40 degree view at depth 1000: beyond any short
    // label's culling sphere.
    const holes = Array.from({ length: 2000 }, (_, i) => ({ id: `W${i}`, index: i, collar: new THREE.Vector3(370 + (i % 6), 0, -1000) }));
    const group = buildHoleLabels(holes, [], { lift: 0 });
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e6);
    updateLabelSprites(group, camera, 800);
    expect(measured).toBe(0);
  });

  it('measures labels only as far as it needs to', () => {
    // 2000 labels well inside the view, 10 shown: only drawn labels need
    // their width.
    const group = buildHoleLabels(gridHoles(2000, 2), [], { lift: 0 });
    const camera = new THREE.OrthographicCamera(-200, 200, 200, -200, 1, 1e6);
    camera.position.set(45, 45, 1000);
    updateLabelSprites(group, camera, 800, { maxLabels: 10 });
    expect(group.children.filter((s) => s.visible)).toHaveLength(10);
    expect(measured).toBeLessThanOrEqual(20);
  });

  it('shows a label with frustum culling off by its screen bounds alone', () => {
    // three.js would cull its tiny (screen-sized) sphere at x = 370, but the
    // label reaches about 115 units left, into the view (edge at 364).
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1e6);
    const group = buildHoleLabels([{ id: 'L'.repeat(40), index: 0, collar: new THREE.Vector3(370, 0, -1000) }], [], { lift: 0 });
    updateLabelSprites(group, camera, 800);
    expect(group.children[0].visible).toBe(false);
    group.children[0].frustumCulled = false;
    updateLabelSprites(group, camera, 800);
    expect(group.children[0].visible).toBe(true);
  });

  it('updates a cloned label group', () => {
    const group = buildHoleLabels(gridHoles(20), [], { lift: 5 });
    const clone = group.clone();
    const camera = new THREE.OrthographicCamera(-300, 300, 300, -300, 1, 1e6);
    camera.position.set(200, 150, 1000);
    updateLabelSprites(clone, camera, 800);
    updateLabelSprites(group, camera, 800);
    const shown = (g) => g.children.filter((s) => s.visible).map((s) => s.userData.holeId);
    expect(shown(clone)).toHaveLength(20);
    expect(shown(clone)).toEqual(shown(group));
  });

  it('gives a clone of a drawn group its own textures', () => {
    const group = buildHoleLabels(gridHoles(4), [], { lift: 5 });
    const camera = new THREE.OrthographicCamera(-60, 60, 60, -60, 1, 1e6);
    camera.position.set(0, 0, 1000);
    updateLabelSprites(group, camera, 800, { maxLabels: 1 });
    const originalMaterials = group.children.map((s) => s.material);
    const disposed = new Set();
    for (const m of originalMaterials) {
      const dispose = m.map?.dispose?.bind(m.map);
      if (m.map) m.map.dispose = () => { disposed.add(m); dispose(); };
    }
    const clone = group.clone();
    for (const x of [100, 0, 100]) {
      camera.position.set(x, x, 1000);
      updateLabelSprites(clone, camera, 800, { maxLabels: 1 });
    }
    // The clone holds one texture of its own and never disposes the
    // original's.
    const cloneTextures = new Set(clone.children.map((s) => s.material.map).filter(Boolean));
    expect(cloneTextures.size).toBe(1);
    expect(originalMaterials.some((m) => clone.children.some((s) => s.material === m && m.map))).toBe(false);
    expect(disposed.size).toBe(0);
    expect(group.children.map((s) => s.material)).toEqual(originalMaterials);
  });

  it('clips only labels that may cross a section plane', () => {
    const group = buildHoleLabels(gridHoles(400, 5), [], { lift: 0 });
    const camera = new THREE.OrthographicCamera(-200, 200, 200, -200, 1, 1e6);
    camera.position.set(50, 50, 500);
    // Every label is well inside the kept half-space: two cheap plane tests
    // each (surely cut away, surely kept), none from clipping.
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1000);
    let tests = 0;
    const distanceToPoint = plane.distanceToPoint.bind(plane);
    plane.distanceToPoint = (point) => { tests += 1; return distanceToPoint(point); };
    updateLabelSprites(group, camera, 800, { clippingPlanes: [plane] });
    expect(tests).toBe(2 * 400);
    expect(group.children.filter((s) => s.visible)).toHaveLength(400);
  });

  it('bounds an unmeasured label by its length, however long', () => {
    // 250 characters at 6 px each: 1510 px wide, 377.5 units here; anchored
    // at x = 250, its left part is on screen.
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    const group = buildHoleLabels([{ id: 'L'.repeat(250), index: 0, collar: new THREE.Vector3(250, 0, 0) }], [], { lift: 0 });
    updateLabelSprites(group, camera, 800);
    expect(group.children[0].visible).toBe(true);
  });

  it('does not count a label that only touches the screen edge', () => {
    // An 18 px label (4.5 units) centred at y = 102.25 ends exactly at the
    // top edge.
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    const group = buildHoleLabels([
      { id: 'edge', index: 0, collar: new THREE.Vector3(0, 102.25, 0) },
      { id: 'on', index: 1, collar: new THREE.Vector3(90, 90, 0) },
    ], [], { lift: 0 });
    updateLabelSprites(group, camera, 800, { maxLabels: 1 });
    expect(group.children.filter((s) => s.visible).map((s) => s.userData.holeId)).toEqual(['on']);
  });

  it('shows labels nearer than the cutoff before labels tied at it', () => {
    const holes = [10, -10, 0].map((x, index) => ({ id: `X${x}`, index, collar: new THREE.Vector3(x, 0, 0) }));
    const group = buildHoleLabels(holes, [], { lift: 5 });
    const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1e6);
    camera.position.set(0, 0, 500);
    updateLabelSprites(group, camera, 800, { maxLabels: 2 });
    const shown = group.children.filter((s) => s.visible).map((s) => s.userData.holeId);
    expect(shown).toHaveLength(2);
    expect(shown).toContain('X0');
  });

  it('shows the nearest labels when more are in view than the limit', () => {
    const group = buildHoleLabels(gridHoles(400), [], { lift: 5 });
    const camera = new THREE.OrthographicCamera(-2000, 2000, 2000, -2000, 1, 1e6);
    camera.position.set(0, 0, 1000);
    camera.lookAt(0, 0, 0);
    updateLabelSprites(group, camera, 800, { maxLabels: 10 });
    const shown = group.children.filter((s) => s.visible);
    expect(shown).toHaveLength(10);
    expect(canvases).toBe(10);
    const nearest = [...group.children]
      .sort((a, b) => camera.position.distanceTo(a.position) - camera.position.distanceTo(b.position))
      .slice(0, 10);
    expect(new Set(shown)).toEqual(new Set(nearest));
    expect(shown.every((s) => s.material.opacity === 1)).toBe(true); // orthographic: no fade
  });

  it('keeps at most the limit of label textures as the view moves', () => {
    const group = buildHoleLabels(gridHoles(400), [], { lift: 5 });
    const camera = new THREE.OrthographicCamera(-2000, 2000, 2000, -2000, 1, 1e6);
    const disposed = new Set();
    for (const x of [0, 600, 1200, 1800, 600]) {
      camera.position.set(x, x, 1000);
      updateLabelSprites(group, camera, 800, { maxLabels: 10 });
      drawnTextures(group).forEach((t) => {
        if (!t.userData.watched) {
          t.userData.watched = true;
          t.addEventListener('dispose', () => disposed.add(t));
        }
      });
      expect(drawnTextures(group).length).toBeLessThanOrEqual(10);
      expect(group.children.filter((s) => s.visible)).toHaveLength(10);
    }
    expect(disposed.size).toBeGreaterThan(0);
    expect(drawnTextures(group).some((t) => disposed.has(t))).toBe(false);
  });

  it('defaults to a limit that covers a demo-sized project', () => {
    expect(MAX_HOLE_LABEL_TEXTURES).toBeGreaterThanOrEqual(1000);
    const group = buildHoleLabels(gridHoles(600), [], { lift: 5 });
    const camera = new THREE.OrthographicCamera(-5000, 5000, 5000, -5000, 1, 1e6);
    camera.position.set(1200, 1200, 1000);
    updateLabelSprites(group, camera, 800);
    expect(group.children.filter((s) => s.visible)).toHaveLength(600);
  });

  it('releases drawn label textures on dispose and leaves other groups drawable', () => {
    const first = buildHoleLabels(gridHoles(20), [], { lift: 5 });
    const camera = new THREE.OrthographicCamera(-2000, 2000, 2000, -2000, 1, 1e6);
    camera.position.set(0, 0, 1000);
    updateLabelSprites(first, camera, 800);
    const textures = drawnTextures(first);
    expect(textures).toHaveLength(20);
    let disposed = 0;
    textures.forEach((t) => t.addEventListener('dispose', () => { disposed += 1; }));
    disposeAnnotationGroup(first);
    expect(disposed).toBe(20);
    const second = buildHoleLabels(gridHoles(20), [], { lift: 5 });
    updateLabelSprites(second, camera, 800);
    expect(second.children.filter((s) => s.visible)).toHaveLength(20);
  });

  it('builds no labels without a document', () => {
    vi.unstubAllGlobals();
    expect(buildHoleLabels(gridHoles(5)).children).toHaveLength(0);
  });
});
