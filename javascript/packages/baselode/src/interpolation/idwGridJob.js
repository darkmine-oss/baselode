/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { buildIdwIndex, createIdwScratch, fillIdwGrid } from './idwKernel.js';

/** Name given to IDW grid workers, which the worker entry checks. */
export const IDW_WORKER_NAME = 'baselode-idw-grid';

/**
 * Evaluate an IDW voxel grid slab by slab, reporting progress after each
 * slab. Runs in the IDW worker (see `idwGrid.worker.js`), or anywhere a
 * caller wants the same messages.
 *
 * @param {{samples: {xs: Float64Array, ys: Float64Array, zs: Float64Array, vs: Float64Array, cellSize: number},
 *   params: object, grid: {min: number[], voxelSize: number[], dims: number[]}}} job
 * @param {(message: object, transfer?: Transferable[]) => void} post -
 *   Receives `{type: 'progress', completed, total}` after each slab, then
 *   `{type: 'done', values, nodataMask}` with both buffers to transfer.
 */
export function runIdwGridJob(job, post) {
  // Acknowledge the job before the first (possibly long) slab.
  post({ type: 'started' });
  const { samples, params, grid } = job;
  const index = buildIdwIndex(samples.xs, samples.ys, samples.zs, samples.vs, samples.cellSize, samples.hitVs);
  const [nx, ny, nz] = grid.dims;
  const slab = nx * ny;
  const total = slab * nz;
  const values = new Float32Array(total);
  const nodataMask = new Uint8Array(total);
  const scratch = createIdwScratch();
  for (let iz = 0; iz < nz; iz++) {
    fillIdwGrid(index, params, grid, values, nodataMask, iz * slab, (iz + 1) * slab, scratch);
    // Every slab only if asked for; the last always (the caller stops
    // polling for cancellation once everything is computed).
    if (job.progress || iz === nz - 1) post({ type: 'progress', completed: (iz + 1) * slab, total });
  }
  post({ type: 'done', values, nodataMask }, [values.buffer, nodataMask.buffer]);
}
