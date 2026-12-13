/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Web Worker entry for IDW voxel grids: one job per worker.
import { runIdwGridJob } from './idwGridJob.js';

self.onmessage = (event) => {
  runIdwGridJob(event.data, (message, transfer) => self.postMessage(message, transfer || []));
};
