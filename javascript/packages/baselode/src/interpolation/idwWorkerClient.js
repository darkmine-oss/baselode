/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IDW_WORKER_NAME } from './idwGridJob.js';

// A worker that has not acknowledged its job by then is stopped and the
// build runs on the calling thread (e.g. a runtime that dropped the worker
// name, so the entry never installed its handler).
const START_TIMEOUT_MS = 5000;

/**
 * Start the IDW worker. Its code is bundled inline (started from a Blob
 * URL), so applications need no bundler or asset configuration; it is only
 * loaded when an IDW grid is first built.
 * @returns {Promise<Worker>}
 */
export async function createIdwWorker() {
  const { default: IdwWorker } = await import('./idwGrid.worker.js?worker&inline');
  return new IdwWorker({ name: IDW_WORKER_NAME });
}

/**
 * Run an IDW grid job (see `idwGridJob.js`) in a worker.
 *
 * Resolves with `{values, nodataMask}`, or with `null` if the worker could
 * not start or failed, so the caller can build on the main thread instead
 * (for example where a Content-Security-Policy forbids `blob:` workers).
 * When `cancellationToken.cancelled` is set, the worker is stopped and the
 * promise resolves with `{cancelled: true}`.
 *
 * @param {object} job
 * @param {object} [options]
 * @param {(progress: {completed: number, total: number}) => void} [options.onProgress]
 * @param {{cancelled: boolean}} [options.cancellationToken]
 * @param {() => Promise<Worker>} [options.createWorker] - Worker factory
 *   (defaults to {@link createIdwWorker}; replaceable for tests)
 * @param {number} [options.startTimeoutMs=5000] - How long to wait for the
 *   worker to acknowledge the job before falling back
 * @returns {Promise<{values: Float32Array, nodataMask: Uint8Array}|{cancelled: true}|null>}
 *   Rejects with the error if `onProgress` throws.
 */
export async function runIdwGridInWorker(job, options = {}) {
  const { onProgress, cancellationToken, createWorker = createIdwWorker, startTimeoutMs = START_TIMEOUT_MS } = options;
  if (cancellationToken?.cancelled) return { cancelled: true };
  return new Promise((resolve, reject) => {
    let settled = false;
    let worker = null;
    const finish = (result, failed = false, error = undefined) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(startTimer);
      worker?.terminate();
      if (failed) reject(error); else resolve(result);
    };
    // Watched from the start, while the worker loads too: a busy worker
    // cannot read a flag, so cancellation is checked here and the worker
    // stopped; one not acknowledging its job in time is abandoned.
    const poll = setInterval(() => {
      if (cancellationToken?.cancelled) finish({ cancelled: true });
    }, 50);
    const startTimer = setTimeout(() => finish(null), startTimeoutMs);
    const start = () => {
      worker.onmessage = (event) => {
        const message = event.data;
        clearTimeout(startTimer);
        if (message?.type === 'started') return;
        // A finished grid is used even if cancelled meanwhile, as the main
        // thread returns one cancelled after its last slab started.
        if (message?.type === 'done') {
          finish({ values: message.values, nodataMask: message.nodataMask });
          return;
        }
        if (cancellationToken?.cancelled) { finish({ cancelled: true }); return; }
        if (message?.type === 'progress') {
          // A throwing callback fails the build, as it does on the main thread.
          try {
            onProgress?.({ completed: message.completed, total: message.total });
          } catch (error) {
            finish(null, true, error);
            return;
          }
          // Every voxel is computed: wait for the grid (or a worker error)
          // even if cancelled now, as the main thread would return it.
          if (message.completed >= message.total) clearInterval(poll);
        }
      };
      worker.onerror = (event) => {
        event?.preventDefault?.();
        finish(null);
      };
      worker.onmessageerror = () => finish(null);
      try {
        worker.postMessage({ ...job, progress: Boolean(onProgress) });
      } catch {
        finish(null);
      }
    };
    Promise.resolve().then(createWorker).then((created) => {
      // Cancelled or timed out while loading: never sent the job.
      if (cancellationToken?.cancelled) finish({ cancelled: true });
      if (settled) { created.terminate(); return; }
      worker = created;
      start();
    }, () => finish(null));
  });
}
