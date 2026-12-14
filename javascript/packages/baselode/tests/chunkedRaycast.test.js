/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import { useChunkedRaycast } from '../src/viz/chunkedRaycast.js';
import { createTerrainSurface } from '../src/viz/terrainScene.js';
import { setBlocks } from '../src/viz/blockModelScene.js';

// A seeded generator, so failures reproduce.
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function terrain(size = 120, seed = 1) {
  const rand = random(seed);
  const elevations = new Float64Array(size * size);
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      elevations[r * size + c] = 300 + 40 * Math.sin(r / 9) * Math.cos(c / 7) + rand() * 3;
    }
  }
  // A NoData hole.
  for (let r = 40; r < 50; r += 1) for (let c = 60; c < 75; c += 1) elevations[r * size + c] = NaN;
  const layer = createTerrainSurface({
    grid: { width: size, height: size, elevations },
    bounds: { minX: 500000, minY: 6500000, maxX: 502000, maxY: 6502000 },
    vertexBudget: size,
  });
  return layer.mesh;
}

// Boxes in random order, so chunk boxes overlap heavily.
function boxSoup(count = 400, seed = 2) {
  const rand = random(seed);
  const parts = [];
  for (let i = 0; i < count; i += 1) {
    const g = new THREE.BoxGeometry(1 + rand() * 4, 1 + rand() * 4, 1 + rand() * 4);
    g.translate(rand() * 100, rand() * 100, rand() * 100);
    parts.push(g);
  }
  const positions = [];
  const indices = [];
  let base = 0;
  for (const g of parts) {
    positions.push(...g.attributes.position.array);
    indices.push(...Array.from(g.index.array, (i) => i + base));
    base += g.attributes.position.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
}

// What three.js's own raycast returns for the same mesh and ray.
function plainHits(mesh, raycaster) {
  const own = mesh.raycast;
  mesh.raycast = THREE.Mesh.prototype.raycast;
  try {
    return raycaster.intersectObject(mesh, false);
  } finally {
    mesh.raycast = own;
  }
}

function comparable(hits) {
  return hits.map((h) => ({
    distance: h.distance,
    point: h.point.toArray(),
    faceIndex: h.faceIndex,
    face: { a: h.face.a, b: h.face.b, c: h.face.c, normal: h.face.normal.toArray() },
    object: h.object,
  }));
}

// Rays from around and above the mesh's bounds toward random points in it,
// some grazing.
function rays(mesh, count, seed) {
  const rand = random(seed);
  mesh.updateMatrixWorld();
  const box = new THREE.Box3().setFromObject(mesh);
  const size = box.getSize(new THREE.Vector3());
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const target = new THREE.Vector3(
      box.min.x + rand() * size.x, box.min.y + rand() * size.y, box.min.z + rand() * size.z,
    );
    const from = target.clone().add(new THREE.Vector3(
      (rand() - 0.5) * size.x * 3, (rand() - 0.5) * size.y * 3, (rand() < 0.2 ? 0.01 : rand()) * (size.z + 1) * 3,
    ));
    out.push(new THREE.Raycaster(from, target.clone().sub(from).normalize()));
  }
  return out;
}

function expectSameHits(mesh, raycasters) {
  let hitRays = 0;
  for (const raycaster of raycasters) {
    const expected = plainHits(mesh, raycaster);
    const actual = raycaster.intersectObject(mesh, false);
    expect(comparable(actual)).toEqual(comparable(expected));
    if (expected.length) hitRays += 1;
  }
  return hitRays;
}

describe('chunked raycasting', () => {
  it('finds exactly the hits three.js finds on terrain', () => {
    const mesh = terrain();
    expect(mesh.raycast).not.toBe(THREE.Mesh.prototype.raycast);
    expect(expectSameHits(mesh, rays(mesh, 300, 3))).toBeGreaterThan(100);
  });

  it('finds exactly the hits three.js finds on unordered geometry', () => {
    const mesh = useChunkedRaycast(boxSoup());
    expect(expectSameHits(mesh, rays(mesh, 300, 4))).toBeGreaterThan(100);
  });

  it('honours the mesh transform, draw range and front-side faces', () => {
    const mesh = useChunkedRaycast(boxSoup(300, 5));
    mesh.position.set(1000, -50, 20);
    mesh.rotation.set(0.3, -0.7, 1.1);
    mesh.scale.set(2, 0.5, 1.5);
    mesh.material.side = THREE.FrontSide;
    mesh.geometry.setDrawRange(36 * 40 + 3, 36 * 150);
    expect(expectSameHits(mesh, rays(mesh, 300, 6))).toBeGreaterThan(10);
  });

  // A ray down past the terrain's east edge (x 502000), beyond the chunk
  // boxes' padding: it reaches the surface only once the surface moves
  // 1000 east, so it hits only if the chunk boxes followed.
  const eastOfTerrain = () => new THREE.Raycaster(new THREE.Vector3(502500, 6501000, 5000), new THREE.Vector3(0, 0, -1));
  const expectHitsThatMatch = (mesh, raycaster) => {
    const expected = plainHits(mesh, raycaster);
    expect(expected.length).toBeGreaterThan(0);
    expect(comparable(raycaster.intersectObject(mesh, false))).toEqual(comparable(expected));
  };

  it('follows the mesh when it moves and the geometry when it changes', () => {
    const mesh = terrain(60, 9);
    const down = new THREE.Raycaster(new THREE.Vector3(501000, 6501000, 2000), new THREE.Vector3(0, 0, -1));
    const before = down.intersectObject(mesh, false)[0].point.z;
    mesh.position.z = 100;
    mesh.updateMatrixWorld();
    expect(down.intersectObject(mesh, false)[0].point.z).toBeCloseTo(before + 100, 4);
    const raycaster = eastOfTerrain();
    expect(raycaster.intersectObject(mesh, false)).toHaveLength(0);
    const position = mesh.geometry.attributes.position;
    for (let i = 0; i < position.count; i += 1) position.setX(i, position.getX(i) + 1000);
    position.needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
    mesh.geometry.boundingBox = null;
    expectHitsThatMatch(mesh, raycaster);
  });

  it('rebuilds its chunks when the position or index attribute is replaced', () => {
    const mesh = terrain(60, 11);
    const raycaster = eastOfTerrain();
    expect(raycaster.intersectObject(mesh, false)).toHaveLength(0);
    const moved = mesh.geometry.attributes.position.clone();
    for (let i = 0; i < moved.count; i += 1) moved.setX(i, moved.getX(i) + 1000);
    mesh.geometry.setAttribute('position', moved);
    mesh.geometry.computeBoundingSphere();
    mesh.geometry.boundingBox = null;
    expectHitsThatMatch(mesh, raycaster);
    // An index of the same length: first every triangle the first one (a
    // corner cell), then the whole surface.
    const source = Array.from(mesh.geometry.index.array);
    const down = new THREE.Raycaster(new THREE.Vector3(502000, 6501000, 5000), new THREE.Vector3(0, 0, -1));
    mesh.geometry.setIndex(source.map((_, i) => source[i % 3]));
    expect(down.intersectObject(mesh, false)).toHaveLength(0);
    mesh.geometry.setIndex(source);
    expectHitsThatMatch(mesh, down);
  });

  it('matches three.js for draw ranges starting mid-triangle and for material groups', () => {
    const mesh = terrain(20, 12);
    mesh.geometry.setDrawRange(1, 483);
    expectSameHits(mesh, rays(mesh, 200, 13));
    mesh.geometry.setDrawRange(0, Infinity);
    mesh.geometry.addGroup(600, 300, 0);
    mesh.geometry.addGroup(0, 600, 0);
    expectSameHits(mesh, rays(mesh, 200, 14));
  });

  it('matches three.js on interleaved positions after the geometry moves', () => {
    const mesh = terrain(30, 15);
    const position = mesh.geometry.attributes.position;
    const buffer = new THREE.InterleavedBuffer(new Float32Array(position.count * 3), 3);
    const interleaved = new THREE.InterleavedBufferAttribute(buffer, 3, 0);
    for (let i = 0; i < position.count; i += 1) interleaved.setXYZ(i, position.getX(i), position.getY(i), position.getZ(i));
    mesh.geometry.setAttribute('position', interleaved);
    // Just past the east edge, which the surface covers only once moved.
    const raycaster = new THREE.Raycaster(new THREE.Vector3(502030, 6501000, 5000), new THREE.Vector3(0, 0, -1));
    expect(raycaster.intersectObject(mesh, false)).toHaveLength(0);
    mesh.geometry.translate(50, 0, 0);
    const expected = plainHits(mesh, raycaster);
    expect(expected.length).toBeGreaterThan(0);
    expect(comparable(raycaster.intersectObject(mesh, false))).toEqual(comparable(expected));
  });

  it('matches three.js on an interleaved index after it changes', () => {
    const mesh = terrain(30, 16);
    const source = mesh.geometry.index.array;
    // At first every triangle is the first one (a corner cell)...
    const buffer = new THREE.InterleavedBuffer(new Uint32Array(source.length).map((_, i) => source[i % 3]), 1);
    mesh.geometry.setIndex(new THREE.InterleavedBufferAttribute(buffer, 1, 0));
    const raycaster = new THREE.Raycaster(new THREE.Vector3(501000, 6501000, 5000), new THREE.Vector3(0, 0, -1));
    expect(raycaster.intersectObject(mesh, false)).toHaveLength(0);
    // ...then the whole surface.
    buffer.array.set(source);
    buffer.needsUpdate = true;
    const expected = plainHits(mesh, raycaster);
    expect(expected.length).toBeGreaterThan(0);
    expect(comparable(raycaster.intersectObject(mesh, false))).toEqual(comparable(expected));
  });

  it('picks merged block faces as before', () => {
    const rows = [];
    for (let x = 0; x < 12; x += 1) for (let y = 0; y < 12; y += 1) for (let z = 0; z < 6; z += 1) {
      rows.push({ x: x * 10, y: y * 10, z: z * 10, dx: 10, dy: 10, dz: 10, grade: (x + y + z) % 7 });
    }
    const sceneCtx = { scene: new THREE.Scene(), blocks: [], drillMeshes: [], structuralMeshes: [], selectables: [] };
    setBlocks(sceneCtx, rows, 'grade', { type: 'numeric', min: 0, max: 6 }, { autoCenter: false });
    const mesh = sceneCtx.blocks[0];
    expect(mesh.raycast).not.toBe(THREE.Mesh.prototype.raycast);
    expect(expectSameHits(mesh, rays(mesh, 200, 10))).toBeGreaterThan(50);
  });
});
