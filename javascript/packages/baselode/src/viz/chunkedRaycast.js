/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';

// Faster raycasting for large static indexed meshes (terrain, merged
// blocks). three.js tests every triangle of a mesh on each raycast; hover
// picking does that many times a second. Here the index buffer is split, in
// its existing order, into chunks of consecutive triangles with a bounding
// box each, grouped under a second level of boxes. A raycast tests the
// boxes and runs three.js's own Mesh.raycast only over the chunks the ray
// reaches, with the geometry's draw range narrowed to each chunk in turn.
// Chunks are visited in index order, so the hits, and their order after
// three.js sorts them by distance, are exactly what a full raycast gives.
//
// Meshes whose triangles are laid out spatially (terrain rows, blocks in
// model order) get tight chunk boxes; any layout stays correct, only less
// fast.

const TRIANGLES_PER_CHUNK = 64;
const CHUNKS_PER_NODE = 64;

const chunkIndexes = new WeakMap(); // geometry -> chunk boxes

const _inverse = new THREE.Matrix4();
const _localRay = new THREE.Ray();

/**
 * Make `mesh` raycast through a chunk index. Returns the mesh.
 * Only for meshes with an index buffer and no morph targets or skinning;
 * others keep three.js's raycast.
 * @param {THREE.Mesh} mesh
 * @returns {THREE.Mesh}
 */
export function useChunkedRaycast(mesh) {
  if (mesh?.isMesh && !mesh.isSkinnedMesh && !mesh.isInstancedMesh) mesh.raycast = chunkedRaycast;
  return mesh;
}

function chunkedRaycast(raycaster, intersects) {
  const geometry = this.geometry;
  const index = geometry?.index;
  const position = geometry?.attributes?.position;
  // Fall back where chunks would group triangles differently from three.js:
  // a draw range starting mid-triangle, or material groups (tested group
  // by group, in their own order); and attributes other than plain
  // BufferAttributes (interleaved ones version their shared buffer, so the
  // chunk index could not see their changes).
  if (!index?.isBufferAttribute || !position?.isBufferAttribute
    || geometry.morphAttributes?.position?.length || this.material === undefined
    || geometry.drawRange.start % 3 !== 0 || geometry.groups.length > 0) {
    THREE.Mesh.prototype.raycast.call(this, raycaster, intersects);
    return;
  }
  const chunks = chunkIndexOf(geometry);

  _inverse.copy(this.matrixWorld).invert();
  _localRay.copy(raycaster.ray).applyMatrix4(_inverse);

  const range = geometry.drawRange;
  const { start, count } = range;
  const end = Math.min(index.count, start + count);
  const { boxes, nodes, chunkCount } = chunks;
  const box = new THREE.Box3();
  try {
    for (let node = 0; node < nodes.length / 6; node += 1) {
      if (!rayHitsBox(_localRay, nodes, node, box)) continue;
      const last = Math.min(chunkCount, (node + 1) * CHUNKS_PER_NODE);
      for (let chunk = node * CHUNKS_PER_NODE; chunk < last; chunk += 1) {
        const chunkStart = Math.max(start, chunk * TRIANGLES_PER_CHUNK * 3);
        const chunkEnd = Math.min(end, (chunk + 1) * TRIANGLES_PER_CHUNK * 3);
        if (chunkEnd <= chunkStart || !rayHitsBox(_localRay, boxes, chunk, box)) continue;
        range.start = chunkStart;
        range.count = chunkEnd - chunkStart;
        THREE.Mesh.prototype.raycast.call(this, raycaster, intersects);
      }
    }
  } finally {
    range.start = start;
    range.count = count;
  }
}

function rayHitsBox(ray, boxes, i, box) {
  const o = i * 6;
  box.min.set(boxes[o], boxes[o + 1], boxes[o + 2]);
  box.max.set(boxes[o + 3], boxes[o + 4], boxes[o + 5]);
  return ray.intersectsBox(box);
}

// Chunk and node boxes for a geometry, rebuilt when its positions or index
// change (needsUpdate bumps their versions).
function chunkIndexOf(geometry) {
  const index = geometry.index;
  const position = geometry.attributes.position;
  const known = chunkIndexes.get(geometry);
  if (known && known.position === position && known.index === index && known.positionVersion === position.version
    && known.indexVersion === index.version && known.indexCount === index.count) return known;

  const triangles = Math.floor(index.count / 3);
  const chunkCount = Math.ceil(triangles / TRIANGLES_PER_CHUNK);
  const boxes = new Float64Array(chunkCount * 6);
  const nodes = new Float64Array(Math.ceil(chunkCount / CHUNKS_PER_NODE) * 6);
  for (let n = 0; n < nodes.length; n += 6) {
    nodes[n] = nodes[n + 1] = nodes[n + 2] = Infinity;
    nodes[n + 3] = nodes[n + 4] = nodes[n + 5] = -Infinity;
  }
  for (let chunk = 0; chunk < chunkCount; chunk += 1) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const last = Math.min(index.count, (chunk + 1) * TRIANGLES_PER_CHUNK * 3);
    for (let i = chunk * TRIANGLES_PER_CHUNK * 3; i < last; i += 1) {
      const v = index.getX(i);
      const x = position.getX(v);
      const y = position.getY(v);
      const z = position.getZ(v);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    // Pad by a little more than float rounding, so a ray grazing a
    // triangle on a box face still reaches its chunk.
    const pad = 1e-6 * Math.max(maxX - minX, maxY - minY, maxZ - minZ, Math.abs(minX), Math.abs(minY), Math.abs(minZ),
      Math.abs(maxX), Math.abs(maxY), Math.abs(maxZ), 1);
    const o = chunk * 6;
    boxes[o] = minX - pad; boxes[o + 1] = minY - pad; boxes[o + 2] = minZ - pad;
    boxes[o + 3] = maxX + pad; boxes[o + 4] = maxY + pad; boxes[o + 5] = maxZ + pad;
    const n = Math.floor(chunk / CHUNKS_PER_NODE) * 6;
    for (let a = 0; a < 3; a += 1) {
      nodes[n + a] = Math.min(nodes[n + a], boxes[o + a]);
      nodes[n + 3 + a] = Math.max(nodes[n + 3 + a], boxes[o + 3 + a]);
    }
  }
  const built = {
    boxes, nodes, chunkCount,
    position, index, positionVersion: position.version, indexVersion: index.version, indexCount: index.count,
  };
  chunkIndexes.set(geometry, built);
  return built;
}
