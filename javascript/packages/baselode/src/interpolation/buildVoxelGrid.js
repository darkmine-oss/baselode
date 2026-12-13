/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { IDWSampler } from './IDWSampler.js';
import { createIdwScratch, fillIdwGrid } from './idwKernel.js';
import { runIdwGridInWorker } from './idwWorkerClient.js';

// Voxels an IDWSampler fills between checks of the main-thread time budget.
const IDW_BATCH = 256;

/**
 * A regular 3D voxel grid storing a scalar field.
 *
 * @typedef {object} VoxelGrid
 * @property {import('./computeVolumeBounds.js').VolumeBounds} bounds - World bounding box
 * @property {[number,number,number]} dims      - [nx, ny, nz] — number of voxels per axis
 * @property {[number,number,number]} voxelSize - [vx, vy, vz] — voxel dimensions in world units
 * @property {Float32Array} values              - Flat array (length = nx*ny*nz), indexed as
 *                                               ix + nx*(iy + ny*iz)
 * @property {Uint8Array}   nodataMask          - 1 = no-data, 0 = has value (same indexing)
 */

/**
 * Grid generation options.
 *
 * @typedef {object} GridOptions
 * @property {[number,number,number]} [dims]      - [nx, ny, nz] voxel counts (mutually exclusive with voxelSize)
 * @property {[number,number,number]} [voxelSize] - Voxel size in world units (mutually exclusive with dims)
 */

/**
 * Progress callback.
 * @callback BuildProgressCallback
 * @param {{ completed: number, total: number }} progress
 */

/**
 * Build a {@link VoxelGrid} by evaluating a scalar-field sampler at the center
 * of every voxel cell.
 *
 * An unmodified {@link IDWSampler} is evaluated by the typed-array IDW kernel
 * (`idwKernel.js`), with the same values as calling `getValueAt()` per voxel,
 * in a Web Worker when one is available. Otherwise, and for any other
 * sampler, the build runs on the calling thread, yielding to the event loop
 * every ~12 ms of work.
 * Callers already running in a Web Worker can pass `{ sync: true }`.
 *
 * Memory guidance:
 *   64^3  ≈   1 MB  (Float32 + Uint8)
 *   128^3 ≈   8 MB
 *   256^3 ≈  64 MB  — use with caution
 *
 * @param {import('./IDWSampler.js').IDWSampler} sampler
 * @param {import('./computeVolumeBounds.js').VolumeBounds} bounds
 * @param {[number,number,number]} dims - [nx, ny, nz]
 * @param {object} [options]
 * @param {boolean} [options.sync=false] - Build synchronously on the calling
 *   thread, without yielding (for use inside a worker)
 * @param {boolean} [options.worker=true] - Build an {@link IDWSampler}'s grid
 *   in a Web Worker where available, falling back to the main thread if one
 *   cannot start
 * @param {() => Promise<Worker>} [options.createWorker] - Worker factory, for
 *   tests (defaults to the bundled inline IDW worker)
 * @param {BuildProgressCallback} [options.onProgress] - Called after each XZ slab
 * @param {{ cancelled: boolean }} [options.cancellationToken] - Set .cancelled=true to abort;
 *   voxels not computed by then are marked no data
 * @returns {Promise<VoxelGrid>}
 */
export async function buildVoxelGrid(sampler, bounds, dims, options = {}) {
  const { sync = false, onProgress, cancellationToken, worker = true, createWorker } = options;

  const [nx, ny, nz] = dims.map(d => Math.max(1, Math.round(d)));

  const [minX, minY, minZ] = bounds.min;
  const [sizeX, sizeY, sizeZ] = bounds.size;

  const vx = nx > 0 ? sizeX / nx : 0;
  const vy = ny > 0 ? sizeY / ny : 0;
  const vz = nz > 0 ? sizeZ / nz : 0;

  const total = nx * ny * nz;

  // Recognise the sampler's own no-data sentinel (default NaN, but
  // callers can configure a finite sentinel like `-9999`).  Without
  // this, a finite sentinel would be written to `values` as a valid
  // datum and downstream rendering would treat it as a real value.
  const sentinel = sampler && typeof sampler.nodataValue === 'number'
    ? sampler.nodataValue
    : NaN;
  const sentinelIsFinite = Number.isFinite(sentinel);

  // Yield to the event loop after this long working, rather than after a
  // fixed voxel count: each setTimeout(0) costs a few ms of idle time.
  const YIELD_AFTER_MS = 12;
  let lastYield = _now();
  // Callers await this only when !sync, so a sync build never suspends.
  const dueToYield = () => _now() - lastYield >= YIELD_AFTER_MS;
  const yieldNow = async () => {
    await _yield();
    lastYield = _now();
  };
  let cursor = 0;

  // An IDWSampler's field is evaluated a slab at a time by the typed-array
  // kernel, with the same results as calling getValueAt() per voxel.
  // Only a plain IDWSampler: a subclass, or an instance with its own
  // getValueAt or nodataValue, may change what they mean, so it is sampled
  // voxel by voxel below.
  if (
    sampler
    && Object.getPrototypeOf(sampler) === IDWSampler.prototype
    && !Object.hasOwn(sampler, 'getValueAt')
    && !Object.hasOwn(sampler, 'nodataValue')
  ) {
    // Captured now, so a later setSamples() does not change this build.
    const samples = sampler.kernelSamples;
    const index = sampler.kernelIndex;
    const params = sampler.kernelParams;
    const grid = { min: [minX, minY, minZ], voxelSize: [vx, vy, vz], dims: [nx, ny, nz] };
    const gridOf = (values, nodataMask) => ({ bounds, dims: [nx, ny, nz], voxelSize: [vx, vy, vz], values, nodataMask });

    // Off the main thread where workers are available; on the main thread,
    // with the same values, if the worker cannot start or fails. The worker
    // allocates the grid; one is only allocated here if needed.
    let reported = 0; // progress already reported, which a fallback does not repeat
    if (!sync && worker && (createWorker || typeof Worker !== 'undefined')) {
      const built = await runIdwGridInWorker({ samples, params, grid }, {
        onProgress: onProgress && ((progress) => { reported = progress.completed; onProgress(progress); }),
        cancellationToken,
        createWorker,
      });
      // Cancelled: nothing was computed here, so every voxel is no data.
      if (built?.cancelled) return gridOf(new Float32Array(total), new Uint8Array(total).fill(1));
      if (built) return gridOf(built.values, built.nodataMask);
    }

    const values = new Float32Array(total);
    const nodataMask = new Uint8Array(total);
    const scratch = createIdwScratch();
    const slab = nx * ny;
    for (let iz = 0; iz < nz; iz++) {
      if (cancellationToken?.cancelled) break;
      // Up to IDW_BATCH voxels between checks of the time budget, whatever
      // the row length.
      const slabEnd = (iz + 1) * slab;
      while (cursor < slabEnd) {
        const to = Math.min(slabEnd, cursor + IDW_BATCH);
        fillIdwGrid(index, params, grid, values, nodataMask, cursor, to, scratch);
        cursor = to;
        if (!sync && dueToYield()) await yieldNow();
      }
      if (onProgress && cursor > reported) onProgress({ completed: cursor, total });
    }
    // Voxels a cancelled build never reached are no data.
    nodataMask.fill(1, cursor);
    return gridOf(values, nodataMask);
  }

  const values = new Float32Array(total);
  const nodataMask = new Uint8Array(total);

  for (let iz = 0; iz < nz; iz++) {
    if (cancellationToken?.cancelled) break;

    const wz = minZ + (iz + 0.5) * vz;

    for (let iy = 0; iy < ny; iy++) {
      const wy = minY + (iy + 0.5) * vy;

      for (let ix = 0; ix < nx; ix++) {
        const wx = minX + (ix + 0.5) * vx;
        const idx = ix + nx * (iy + ny * iz);

        const v = sampler.getValueAt(wx, wy, wz);
        const isNoData = (
          v === null
          || (typeof v === 'number' && !isFinite(v))
          || (sentinelIsFinite && v === sentinel)
        );
        if (isNoData) {
          nodataMask[idx] = 1;
          values[idx] = 0;
        } else {
          values[idx] = v;
          nodataMask[idx] = 0;
        }
        cursor++;

        // Yield to the event loop periodically to avoid main-thread freezes
        if (!sync && (cursor & 1023) === 0 && dueToYield()) await yieldNow();
      }
    }

    if (onProgress) {
      onProgress({ completed: cursor, total });
    }
  }
  // Voxels a cancelled build never reached are no data.
  nodataMask.fill(1, cursor);

  return {
    bounds,
    dims:      [nx, ny, nz],
    voxelSize: [vx, vy, vz],
    values,
    nodataMask,
  };
}

/**
 * Compute voxel dimensions and total count from a bounds + dims pair.
 *
 * @param {import('./computeVolumeBounds.js').VolumeBounds} bounds
 * @param {[number,number,number]} dims
 * @returns {{ voxelSize: [number,number,number], total: number }}
 */
export function voxelGridStats(bounds, dims) {
  const [nx, ny, nz] = dims.map(d => Math.max(1, Math.round(d)));
  const [sizeX, sizeY, sizeZ] = bounds.size;
  return {
    voxelSize: [sizeX / nx, sizeY / ny, sizeZ / nz],
    total: nx * ny * nz,
  };
}

/** @private */
function _now() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

/** @private */
function _yield() {
  return new Promise(resolve => setTimeout(resolve, 0));
}
