/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Web Worker entry for IDW voxel grids: one job per worker.
import { IDW_WORKER_NAME, runIdwGridJob } from './idwGridJob.js';

// Only in a worker created for IDW grids: a bundler that does not turn this
// module into a worker runs it on the calling thread, page or worker (the
// build then falls back to that thread), whose onmessage it must not take.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope && self.name === IDW_WORKER_NAME) {
  self.onmessage = (event) => {
    runIdwGridJob(event.data, (message, transfer) => self.postMessage(message, transfer || []));
  };
}
