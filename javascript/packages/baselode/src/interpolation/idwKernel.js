/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Inverse-distance-weighting kernel on typed arrays.
 *
 * Self-contained (no imports, no shared state) so it can run on the main
 * thread or in a worker. Results are bit-identical to the original
 * object-based path (`SpatialHash3D` with cells of `cellSize`, then
 * `IDWSampler`): neighbours are visited in the same cell order (x, then y,
 * then z, ascending) and in insertion order within a cell, so weights are
 * summed in the same order; a nearest-`maxNeighbors` selection breaks
 * distance ties by that order, as the stable sort it replaces did; and the
 * weights use the same arithmetic.
 *
 * @module idwKernel
 */

// Dense cell tables up to this many cells; beyond, occupied cells are looked
// up in a Map (samples sparse over a large extent).
const MAX_DENSE_CELLS = 1 << 22;
// Nearest-neighbour caps up to this keep a sorted insertion list; larger
// ones sort, as insertion would cost up to k steps per candidate.
const MAX_INSERTION_K = 32;

/**
 * Build the spatial index: sample ids grouped by hash cell (a stable
 * counting sort, so each cell keeps insertion order).
 *
 * @param {Float64Array} xs
 * @param {Float64Array} ys
 * @param {Float64Array} zs
 * @param {Float64Array} vs - Sample values, as weighted between samples
 * @param {number} cellSize - Hash cell size in world units
 * @param {Float64Array} [hitVs] - Values returned for an exact hit, where
 *   they differ from `vs` (a null value weighs as 0 but is no data on a hit)
 * @returns {object} Index for {@link idwValueAt} and {@link fillIdwGrid}
 */
export function buildIdwIndex(xs, ys, zs, vs, cellSize, hitVs = vs) {
  const cs = Math.abs(Number(cellSize) || 25);
  const n = xs.length;
  const cellX = new Float64Array(n);
  const cellY = new Float64Array(n);
  const cellZ = new Float64Array(n);
  const ids = new Int32Array(n);
  let kept = 0;
  let minCx = Infinity, minCy = Infinity, minCz = Infinity;
  let maxCx = -Infinity, maxCy = -Infinity, maxCz = -Infinity;
  for (let i = 0; i < n; i++) {
    // A sample with a non-finite coordinate never matched a query before
    // (no query generated its cell key), so it is left out.
    const cx = Math.floor(xs[i] / cs);
    const cy = Math.floor(ys[i] / cs);
    const cz = Math.floor(zs[i] / cs);
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)) continue;
    cellX[kept] = cx; cellY[kept] = cy; cellZ[kept] = cz; ids[kept] = i;
    kept++;
    if (cx < minCx) minCx = cx;
    if (cx > maxCx) maxCx = cx;
    if (cy < minCy) minCy = cy;
    if (cy > maxCy) maxCy = cy;
    if (cz < minCz) minCz = cz;
    if (cz > maxCz) maxCz = cz;
  }
  const index = {
    cellSize: cs, xs, ys, zs, vs, hitVs,
    minCx, minCy, minCz, maxCx, maxCy, maxCz, ncx: 0, ncy: 0, ncz: 0,
    order: new Int32Array(kept),
    cellStart: null, // dense: Int32Array(cells + 1), cell -> range in order
    cellRanges: null, // sparse: Map<key, [start, end]>
    stringKeys: false, // sparse keys 'cx,cy,cz' (absolute) when numbers would be inexact
  };
  if (kept === 0) return index;
  const ncx = maxCx - minCx + 1;
  const ncy = maxCy - minCy + 1;
  const ncz = maxCz - minCz + 1;
  index.ncx = ncx; index.ncy = ncy; index.ncz = ncz;
  const cells = ncx * ncy * ncz;
  // Past 2^53 cells a numeric key is no longer exact: use the original
  // string keys of absolute cell coordinates.
  const stringKeys = cells > Number.MAX_SAFE_INTEGER;
  index.stringKeys = stringKeys;
  const keys = stringKeys ? new Array(kept) : new Float64Array(kept);
  for (let k = 0; k < kept; k++) {
    keys[k] = stringKeys
      ? `${cellX[k]},${cellY[k]},${cellZ[k]}`
      : ((cellX[k] - minCx) * ncy + (cellY[k] - minCy)) * ncz + (cellZ[k] - minCz);
  }
  // Dense only while the table is small next to the samples; otherwise
  // (a few samples far apart) the Map, which finds the same samples.
  if (cells <= MAX_DENSE_CELLS && cells <= 64 * kept + 65536) {
    const start = new Int32Array(cells + 1);
    for (let k = 0; k < kept; k++) start[keys[k] + 1]++;
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    const fill = start.slice(0, cells);
    for (let k = 0; k < kept; k++) index.order[fill[keys[k]]++] = ids[k];
    index.cellStart = start;
  } else {
    const byKey = new Map();
    for (let k = 0; k < kept; k++) {
      const list = byKey.get(keys[k]);
      if (list) list.push(ids[k]); else byKey.set(keys[k], [ids[k]]);
    }
    const ranges = new Map();
    let at = 0;
    for (const [key, list] of byKey) {
      ranges.set(key, [at, at + list.length]);
      for (const id of list) index.order[at++] = id;
    }
    index.cellRanges = ranges;
  }
  return index;
}

/**
 * Scratch buffers for {@link idwValueAt}, reused across calls.
 * @returns {object}
 */
export function createIdwScratch() {
  return {
    ids: new Int32Array(256), d2: new Float64Array(256),
    topIds: new Int32Array(16), topD2: new Float64Array(16),
    out: { value: NaN, hit: -1 }, // result object for fillIdwGrid
  };
}

function growScratch(scratch, needed) {
  let size = scratch.ids.length;
  while (size < needed) size *= 2;
  const ids = new Int32Array(size); ids.set(scratch.ids);
  const d2 = new Float64Array(size); d2.set(scratch.d2);
  scratch.ids = ids; scratch.d2 = d2;
}

/**
 * Gather the samples within `radius` of (x, y, z), in the original visiting
 * order, as ids and squared distances in `scratch`.
 * @returns {number} How many
 */
function gatherCandidates(index, radius, x, y, z, scratch) {
  const {
    cellSize: cs, xs, ys, zs, order, minCx, minCy, minCz, maxCx, maxCy, maxCz,
    ncy, ncz, cellStart, cellRanges, stringKeys,
  } = index;
  const r2 = radius * radius;
  const cellRadius = Math.ceil(radius / cs);
  const cx0 = Math.floor(x / cs);
  const cy0 = Math.floor(y / cs);
  const cz0 = Math.floor(z / cs);
  // The original window of cells, in absolute cell coordinates as the
  // original loops counted them (relative ones can be far larger), clipped
  // to the occupied cells.
  const cxHi = Math.min(cx0 + cellRadius, maxCx);
  const cyLo = Math.max(cy0 - cellRadius, minCy), cyHi = Math.min(cy0 + cellRadius, maxCy);
  const czLo = Math.max(cz0 - cellRadius, minCz), czHi = Math.min(cz0 + cellRadius, maxCz);
  let ids = scratch.ids;
  let d2s = scratch.d2;
  let count = 0;
  for (let cx = Math.max(cx0 - cellRadius, minCx); cx <= cxHi; cx++) {
    for (let cy = cyLo; cy <= cyHi; cy++) {
      // Keys as buildIdwIndex computed them.
      const row = ((cx - minCx) * ncy + (cy - minCy)) * ncz;
      for (let cz = czLo; cz <= czHi; cz++) {
        const key = row + (cz - minCz);
        let start, end;
        if (cellStart) {
          start = cellStart[key]; end = cellStart[key + 1];
          if (start === end) continue;
        } else {
          const range = cellRanges.get(stringKeys ? `${cx},${cy},${cz}` : key);
          if (!range) continue;
          start = range[0]; end = range[1];
        }
        for (let k = start; k < end; k++) {
          const id = order[k];
          const dx = xs[id] - x, dy = ys[id] - y, dz = zs[id] - z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 <= r2) {
            if (count === ids.length) {
              growScratch(scratch, count + 1);
              ids = scratch.ids; d2s = scratch.d2;
            }
            ids[count] = id;
            d2s[count] = d2;
            count++;
          }
        }
      }
    }
  }
  return count;
}

/**
 * IDW value at (x, y, z), with the same results as `IDWSampler.getValueAt`.
 *
 * @param {object} index - From {@link buildIdwIndex}
 * @param {{power: number, searchRadius: number, maxNeighbors: number|null,
 *   minNeighbors: number, nodataValue: number, epsilon: number}} params
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {object} scratch - From {@link createIdwScratch}
 * @param {{value: number, hit: number}} [out] - Reused result object (create
 *   it with a double `value`, such as NaN, to keep this function optimised)
 * @returns {{value: number, hit: number}} `hit` is the sample id of an exact
 *   (within `epsilon`) hit, whose own value the caller may return, else -1
 */
export function idwValueAt(index, params, x, y, z, scratch, out) {
  const result = out || { value: NaN, hit: -1 };
  result.hit = -1;
  let count = index.order.length > 0 ? gatherCandidates(index, params.searchRadius, x, y, z, scratch) : 0;
  if (count === 0) { result.value = params.nodataValue; return result; }

  let ids = scratch.ids;
  const k = params.maxNeighbors;
  if (k !== null && count > k && k > MAX_INSERTION_K) {
    // Many neighbours kept: a stable sort by distance, as the original did.
    const d2s = scratch.d2;
    const byDistance = Array.from({ length: count }, (_, c) => c)
      .sort((a, b) => d2s[a] - d2s[b] || a - b);
    if (scratch.topIds.length < k) {
      scratch.topIds = new Int32Array(k);
      scratch.topD2 = new Float64Array(k);
    }
    for (let c = 0; c < k; c++) scratch.topIds[c] = ids[byDistance[c]];
    ids = scratch.topIds; count = k;
  } else if (k !== null && count > k) {
    // The k nearest, as a stable sort by distance would order them: a tie
    // goes after the candidates already kept.
    if (scratch.topIds.length < k) {
      scratch.topIds = new Int32Array(k);
      scratch.topD2 = new Float64Array(k);
    }
    const topIds = scratch.topIds, topD2 = scratch.topD2, d2s = scratch.d2;
    let kept = 0;
    for (let c = 0; c < count; c++) {
      const d2 = d2s[c];
      if (kept === k && d2 >= topD2[k - 1]) continue;
      let at = kept < k ? kept : k - 1;
      while (at > 0 && topD2[at - 1] > d2) {
        topD2[at] = topD2[at - 1]; topIds[at] = topIds[at - 1]; at--;
      }
      topD2[at] = d2; topIds[at] = ids[c];
      if (kept < k) kept++;
    }
    ids = topIds; count = kept;
  }
  if (count < params.minNeighbors) { result.value = params.nodataValue; return result; }

  const { xs, ys, zs, vs, hitVs } = index;
  const power = params.power;
  let weightSum = 0;
  let valueSum = 0;
  for (let c = 0; c < count; c++) {
    const id = ids[c];
    // Recompute from the coordinates, as the original kernel did.
    const dx = xs[id] - x, dy = ys[id] - y, dz = zs[id] - z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < params.epsilon) { result.hit = id; result.value = hitVs[id]; return result; }
    // Math.pow(d, 2) is d * d and Math.pow(d, 1) is d, bit for bit, in V8,
    // SpiderMonkey and JavaScriptCore; the general call is much slower.
    const w = 1.0 / (power === 2 ? d * d : power === 1 ? d : Math.pow(d, power));
    weightSum += w;
    valueSum += w * vs[id];
  }
  result.value = weightSum === 0 ? params.nodataValue : valueSum / weightSum;
  return result;
}

/**
 * Evaluate voxel centres `from` to `to - 1` (flat index
 * `ix + nx * (iy + ny * iz)`) into `values` and `nodataMask`, exactly as
 * `buildVoxelGrid` does with an `IDWSampler`.
 *
 * @param {object} index - From {@link buildIdwIndex}
 * @param {object} params - As for {@link idwValueAt}
 * @param {{min: number[], voxelSize: number[], dims: number[]}} grid
 * @param {Float32Array} values
 * @param {Uint8Array} nodataMask
 * @param {number} from
 * @param {number} to
 * @param {object} [scratch] - From {@link createIdwScratch}, to reuse
 *   across calls
 */
export function fillIdwGrid(index, params, grid, values, nodataMask, from, to, scratch = createIdwScratch()) {
  const [minX, minY, minZ] = grid.min;
  const [vx, vy, vz] = grid.voxelSize;
  const [nx, ny] = grid.dims;
  const sentinelIsFinite = Number.isFinite(params.nodataValue);
  const out = scratch.out;
  for (let idx = from; idx < to; idx++) {
    const ix = idx % nx;
    const rest = (idx - ix) / nx;
    const iy = rest % ny;
    const iz = (rest - iy) / ny;
    const v = idwValueAt(
      index, params,
      minX + (ix + 0.5) * vx, minY + (iy + 0.5) * vy, minZ + (iz + 0.5) * vz,
      scratch, out,
    ).value;
    if (!Number.isFinite(v) || (sentinelIsFinite && v === params.nodataValue)) {
      nodataMask[idx] = 1;
      values[idx] = 0;
    } else {
      values[idx] = v;
      nodataMask[idx] = 0;
    }
  }
}
