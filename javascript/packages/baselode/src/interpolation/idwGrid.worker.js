/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Web Worker entry for IDW voxel grids: one job per worker.
import { runIdwGridJob } from './idwGridJob.js';

// Only inside a worker: a bundler that does not turn this module into a
// worker runs it on the calling thread (the build then falls back to the
// main thread), where it must not take over window.onmessage.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = (event) => {
    runIdwGridJob(event.data, (message, transfer) => self.postMessage(message, transfer || []));
  };
}
