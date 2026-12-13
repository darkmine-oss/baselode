/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IDW_WORKER_NAME } from './idwGridJob.js';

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
 * @returns {Promise<{values: Float32Array, nodataMask: Uint8Array}|{cancelled: true}|null>}
 *   Rejects with the error if `onProgress` throws.
 */
export async function runIdwGridInWorker(job, options = {}) {
  const { onProgress, cancellationToken, createWorker = createIdwWorker } = options;
  if (cancellationToken?.cancelled) return { cancelled: true };
  let worker;
  try {
    worker = await createWorker();
  } catch {
    return null;
  }
  // Cancelled while the worker loaded: do not send it the samples.
  if (cancellationToken?.cancelled) {
    worker.terminate();
    return { cancelled: true };
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (result, failed = false, error = undefined) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      worker.terminate();
      if (failed) reject(error); else resolve(result);
    };
    // A busy worker cannot read a flag: check it here and stop the worker.
    const poll = setInterval(() => {
      if (cancellationToken?.cancelled) finish({ cancelled: true });
    }, 50);
    worker.onmessage = (event) => {
      const message = event.data;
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
      worker.postMessage(job);
    } catch {
      finish(null);
    }
  });
}
