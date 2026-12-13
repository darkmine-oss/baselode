/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it, vi } from 'vitest';
import { SpatialHash3D } from '../src/interpolation/SpatialHash3D.js';
import { IDWSampler } from '../src/interpolation/IDWSampler.js';
import { buildVoxelGrid } from '../src/interpolation/buildVoxelGrid.js';
import { computeVolumeBounds } from '../src/interpolation/computeVolumeBounds.js';
import { runIdwGridJob } from '../src/interpolation/idwGridJob.js';

// The object-based IDW evaluation the typed-array kernel replaced, kept here
// as the reference its results must match bit for bit.
function referenceValueAt(samples, options, x, y, z) {
  const power = Math.max(0, Number(options.power ?? 2));
  const radius = Math.max(0, Number(options.searchRadius ?? 50));
  const maxNeighbors = options.maxNeighbors != null && options.maxNeighbors > 0 ? Math.round(options.maxNeighbors) : null;
  const minNeighbors = Math.max(1, Math.round(Number(options.minNeighbors) || 1));
  const nodata = Number.isFinite(options.nodataValue) ? options.nodataValue : NaN;
  const epsilon = Math.max(0, Number(options.epsilon ?? 1e-10));
  const index = new SpatialHash3D({ cellSize: options.cellSize ?? radius });
  index.build(samples);
  let candidates = index.queryRadius(x, y, z, radius);
  if (candidates.length === 0) return nodata;
  if (maxNeighbors !== null && candidates.length > maxNeighbors) {
    candidates = candidates.slice().sort((a, b) => {
      const dxa = a.x - x, dya = a.y - y, dza = a.z - z;
      const dxb = b.x - x, dyb = b.y - y, dzb = b.z - z;
      return (dxa * dxa + dya * dya + dza * dza) - (dxb * dxb + dyb * dyb + dzb * dzb);
    }).slice(0, maxNeighbors);
  }
  if (candidates.length < minNeighbors) return nodata;
  let weightSum = 0;
  let valueSum = 0;
  for (const pt of candidates) {
    const dx = pt.x - x, dy = pt.y - y, dz = pt.z - z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < epsilon) return pt.value;
    const w = 1.0 / Math.pow(d, power);
    weightSum += w;
    valueSum += w * pt.value;
  }
  return weightSum === 0 ? nodata : valueSum / weightSum;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSamples(count, seed, { grid = false, extent = 400 } = {}) {
  const r = rng(seed);
  return Array.from({ length: count }, (_, i) => {
    // On a lattice, many samples are equidistant from a query: ties.
    const q = (v) => (grid ? Math.round(v / 20) * 20 : v);
    return { x: q(r() * extent), y: q(r() * extent), z: q(r() * extent * 0.4), value: r() * 100 - 20 + i * 1e-3 };
  });
}

function sameBits(a, b) {
  return Object.is(a, b) || (Number.isNaN(a) && Number.isNaN(b));
}

describe('IDW kernel', () => {
  const cases = [
    ['scattered, nearest 8', makeSamples(300, 1), { power: 2, searchRadius: 80, maxNeighbors: 8 }],
    ['lattice ties, nearest 5', makeSamples(300, 2, { grid: true }), { power: 2, searchRadius: 60, maxNeighbors: 5 }],
    ['all neighbours, power 1', makeSamples(200, 3), { power: 1, searchRadius: 90 }],
    ['power 3, small cells', makeSamples(200, 4), { power: 3, searchRadius: 70, cellSize: 15, maxNeighbors: 12 }],
    ['minNeighbors 4, finite nodata', makeSamples(80, 5), { power: 2, searchRadius: 40, minNeighbors: 4, nodataValue: -9999 }],
    ['power 0', makeSamples(100, 6), { power: 0, searchRadius: 50 }],
    ['lattice ties, nearest 100 (sorted selection)', makeSamples(400, 9, { grid: true }), { power: 2, searchRadius: 120, maxNeighbors: 100 }],
  ];

  it.each(cases)('matches the original evaluation bit for bit: %s', (_name, samples, options) => {
    const sampler = new IDWSampler(samples, options);
    const r = rng(99);
    for (let i = 0; i < 600; i++) {
      // Some queries on samples (exact hits), the rest anywhere.
      const s = samples[i % samples.length];
      const [x, y, z] = i % 7 === 0 ? [s.x, s.y, s.z] : [r() * 420 - 10, r() * 420 - 10, r() * 170 - 5];
      expect(sameBits(sampler.getValueAt(x, y, z), referenceValueAt(samples, options, x, y, z))).toBe(true);
    }
  });

  it.each([
    ['numeric keys', 5e7, 3e7],
    ['string keys, past 2^53 cells', 4e9, 3e9],
  ])('matches when samples are sparse over a huge extent (%s)', (_name, xStep, yStep) => {
    const samples = makeSamples(60, 7).map((s, i) => ({ ...s, x: s.x + (i % 3) * xStep, y: s.y - (i % 2) * yStep }));
    const options = { power: 2, searchRadius: 120, maxNeighbors: 6, cellSize: 20 };
    const sampler = new IDWSampler(samples, options);
    for (const s of samples) {
      for (const [ox, oy, oz] of [[3, -2, 1], [40, 10, -5], [-90, 0, 30]]) {
        const [x, y, z] = [s.x + ox, s.y + oy, s.z + oz];
        expect(sameBits(sampler.getValueAt(x, y, z), referenceValueAt(samples, options, x, y, z))).toBe(true);
      }
    }
  });

  it('answers queries far from a sample at an extreme coordinate', () => {
    const samples = [{ x: -1e16, y: 0, z: 0, value: 1 }, { x: 0, y: 0, z: 0, value: 2 }];
    const options = { searchRadius: 1 };
    const sampler = new IDWSampler(samples, options);
    expect(sampler.getValueAt(0, 0, 0)).toBe(2);
    expect(sameBits(sampler.getValueAt(0.5, 0, 0), referenceValueAt(samples, options, 0.5, 0, 0))).toBe(true);
  });

  it('reads sample values once, for probes and grids alike', async () => {
    const samples = [{ x: 5, y: 5, z: 5, value: 5 }];
    const sampler = new IDWSampler(samples, { searchRadius: 50 });
    samples[0].value = 25; // changed without setSamples()
    expect(sampler.getValueAt(5, 5, 5)).toBe(5);
    expect(sampler.getValueAt(6, 5, 5)).toBe(5);
    const bounds = { min: [0, 0, 0], max: [10, 10, 10], size: [10, 10, 10] };
    const grid = await buildVoxelGrid(sampler, bounds, [1, 1, 1], { sync: true });
    expect(grid.values[0]).toBe(5);
    sampler.setSamples(samples);
    expect(sampler.getValueAt(5, 5, 5)).toBe(25);
  });

  it('treats a null sample value as no data on an exact hit, in grids too', async () => {
    const samples = [{ x: 5, y: 5, z: 5, value: null }, { x: 9, y: 9, z: 9, value: 4 }];
    const sampler = new IDWSampler(samples, { searchRadius: 50 });
    expect(sampler.getValueAt(5, 5, 5)).toBeNull();
    const bounds = { min: [0, 0, 0], max: [10, 10, 10], size: [10, 10, 10] };
    const grid = await buildVoxelGrid(sampler, bounds, [1, 1, 1], { sync: true });
    expect(grid.nodataMask[0]).toBe(1);
    // Between samples it weighs as 0, as before.
    expect(sameBits(sampler.getValueAt(7, 7, 7), referenceValueAt(samples, { searchRadius: 50 }, 7, 7, 7))).toBe(true);
  });

  it('reads each sample value once', () => {
    let reads = 0;
    const sample = { x: 5, y: 5, z: 5, get value() { reads += 1; return reads; } };
    const sampler = new IDWSampler([sample], { searchRadius: 50 });
    expect(reads).toBe(1);
    expect(sampler.getValueAt(5, 5, 5)).toBe(1);
    expect(sampler.getValueAt(5.5, 5, 5)).toBe(1);
  });

  it('indexes a few far-apart samples sparsely, with the same values', () => {
    const samples = [{ x: 0, y: 0, z: 0, value: 1 }, { x: 4e6, y: 0, z: 0, value: 3 }, { x: 10, y: 0, z: 0, value: 2 }];
    const options = { searchRadius: 50, cellSize: 10 };
    const sampler = new IDWSampler(samples, options);
    expect(sampler.kernelIndex.cellStart).toBeNull();
    for (const x of [0, 5, 7.5, 4e6 - 3]) {
      expect(sameBits(sampler.getValueAt(x, 0, 0), referenceValueAt(samples, options, x, 0, 0))).toBe(true);
    }
  });

  it('ignores samples with non-finite coordinates, as before', () => {
    const samples = [...makeSamples(50, 8), { x: NaN, y: 1, z: 1, value: 1e6 }, { x: 5, y: Infinity, z: 1, value: 1e6 }];
    const options = { power: 2, searchRadius: 500 };
    const sampler = new IDWSampler(samples, options);
    expect(sameBits(sampler.getValueAt(5, 1, 1), referenceValueAt(samples, options, 5, 1, 1))).toBe(true);
    expect(sampler.getValueAt(5, 1, 1)).toBeLessThan(1e5);
  });

  it('returns the sample object\'s own value on an exact hit', () => {
    const samples = [{ x: 0, y: 0, z: 0, value: 7 }, { x: 10, y: 0, z: 0, value: 3 }];
    expect(new IDWSampler(samples, { searchRadius: 50 }).getValueAt(0, 0, 0)).toBe(7);
  });
});

describe('IDW voxel grid in a worker', () => {
  const samples = makeSamples(150, 11);
  const options = { power: 2, searchRadius: 90, maxNeighbors: 8 };
  const bounds = computeVolumeBounds(samples, 0.05);
  const dims = [12, 10, 6];

  // Runs the worker's job in-process, a message at a time.
  function fakeWorkerFactory({ fail = false, failAfter = Infinity } = {}) {
    const created = [];
    const factory = async () => {
      const worker = {
        terminated: false,
        terminate() { this.terminated = true; },
        postMessage(job) {
          if (fail) { setTimeout(() => worker.onerror?.({ preventDefault() {} })); return; }
          const messages = [];
          runIdwGridJob(job, (message) => messages.push(message));
          let delivered = 0;
          const deliver = () => {
            if (worker.terminated || messages.length === 0) return;
            if (delivered === failAfter) { worker.onerror?.({ preventDefault() {} }); return; }
            delivered++;
            worker.onmessage?.({ data: messages.shift() });
            setTimeout(deliver);
          };
          setTimeout(deliver);
        },
      };
      created.push(worker);
      return worker;
    };
    factory.created = created;
    return factory;
  }

  it('builds the same grid as the main thread, reporting progress per slab', async () => {
    const reference = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { sync: true });
    const createWorker = fakeWorkerFactory();
    const onProgress = vi.fn();
    const grid = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { createWorker, onProgress });
    expect(createWorker.created).toHaveLength(1);
    expect(createWorker.created[0].terminated).toBe(true);
    expect(Array.from(grid.values)).toEqual(Array.from(reference.values));
    expect(Array.from(grid.nodataMask)).toEqual(Array.from(reference.nodataMask));
    expect(grid.dims).toEqual(reference.dims);
    expect(onProgress).toHaveBeenCalledTimes(dims[2]);
    expect(onProgress).toHaveBeenLastCalledWith({ completed: 720, total: 720 });
  });

  it('falls back to the main thread when the worker fails or cannot start', async () => {
    const reference = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { sync: true });
    for (const createWorker of [fakeWorkerFactory({ fail: true }), async () => { throw new Error('CSP'); }]) {
      const grid = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { createWorker });
      expect(Array.from(grid.values)).toEqual(Array.from(reference.values));
    }
  });

  it('keeps progress moving forward when a worker fails part way', async () => {
    const completed = [];
    await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
      createWorker: fakeWorkerFactory({ failAfter: 2 }),
      onProgress: ({ completed: c }) => completed.push(c),
    });
    expect(completed).toEqual([120, 240, 360, 480, 600, 720]);
  });

  it('rejects with the error when the progress callback throws', async () => {
    const createWorker = fakeWorkerFactory();
    const failure = new Error('progress UI gone');
    await expect(buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
      createWorker,
      onProgress: () => { throw failure; },
    })).rejects.toBe(failure);
    expect(createWorker.created[0].terminated).toBe(true);
  });

  it('finishes a sync build before returning', () => {
    const onProgress = vi.fn();
    const token = { cancelled: false };
    const pending = buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { sync: true, onProgress, cancellationToken: token });
    token.cancelled = true; // too late: the build has already run
    expect(onProgress).toHaveBeenCalledTimes(dims[2]);
    return pending;
  });

  it('stops the worker when the build is cancelled', async () => {
    const createWorker = fakeWorkerFactory();
    const token = { cancelled: false };
    const grid = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
      createWorker,
      cancellationToken: token,
      onProgress: () => { token.cancelled = true; },
    });
    expect(createWorker.created[0].terminated).toBe(true);
    expect(grid.dims).toEqual(dims);
    // Nothing was computed on this thread: all no data, never zeros as data.
    expect(grid.nodataMask.every((m) => m === 1)).toBe(true);
  });

  it('does not start a worker for a build already cancelled', async () => {
    const createWorker = fakeWorkerFactory();
    const grid = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
      createWorker, cancellationToken: { cancelled: true },
    });
    expect(createWorker.created).toHaveLength(0);
    expect(grid.nodataMask.every((m) => m === 1)).toBe(true);
  });

  it('does not send samples to a worker cancelled while it loaded', async () => {
    const token = { cancelled: false };
    const worker = { terminated: false, terminate() { this.terminated = true; }, postMessage: vi.fn() };
    const grid = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
      createWorker: async () => { token.cancelled = true; return worker; },
      cancellationToken: token,
    });
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(worker.terminated).toBe(true);
    expect(grid.nodataMask.every((m) => m === 1)).toBe(true);
  });

  it('waits for the grid once the last slab is reported, even past the cancellation poll', async () => {
    vi.useFakeTimers();
    try {
      const reference = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { sync: true });
      const token = { cancelled: false };
      let worker;
      const pending = buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
        createWorker: async () => (worker = {
          terminated: false,
          terminate() { this.terminated = true; },
          postMessage(job) { this.messages = []; runIdwGridJob(job, (m) => this.messages.push(m)); },
        }),
        cancellationToken: token,
        onProgress: ({ completed, total }) => { if (completed === total) token.cancelled = true; },
      });
      await vi.waitFor(() => expect(worker?.messages).toBeDefined());
      const done = worker.messages.pop();
      for (const message of worker.messages) worker.onmessage({ data: message });
      await vi.advanceTimersByTimeAsync(500); // polls would have fired
      worker.onmessage({ data: done });
      const grid = await pending;
      expect(Array.from(grid.values)).toEqual(Array.from(reference.values));
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses a finished worker grid cancelled after its last slab', async () => {
    const reference = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { sync: true });
    const token = { cancelled: false };
    const grid = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
      createWorker: fakeWorkerFactory(),
      cancellationToken: token,
      onProgress: ({ completed, total }) => { if (completed === total) token.cancelled = true; },
    });
    expect(Array.from(grid.values)).toEqual(Array.from(reference.values));
    expect(Array.from(grid.nodataMask)).toEqual(Array.from(reference.nodataMask));
  });

  it('marks voxels a cancelled main-thread build never reached as no data', async () => {
    const reference = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { sync: true });
    const token = { cancelled: false };
    const grid = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
      worker: false,
      cancellationToken: token,
      onProgress: () => { token.cancelled = true; },
    });
    const slab = dims[0] * dims[1];
    expect(Array.from(grid.values.subarray(0, slab))).toEqual(Array.from(reference.values.subarray(0, slab)));
    expect(Array.from(grid.nodataMask.subarray(0, slab))).toEqual(Array.from(reference.nodataMask.subarray(0, slab)));
    expect(grid.nodataMask.subarray(slab).every((m) => m === 1)).toBe(true);
  });

  it('yields within long rows on the main thread', async () => {
    let clock = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 20)); // every check is past the budget
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    try {
      await buildVoxelGrid(new IDWSampler(samples, options), bounds, [4000, 1, 1], { worker: false });
      // One yield per 256-voxel batch, not once for the whole row.
      expect(timeout.mock.calls.length).toBeGreaterThanOrEqual(15);
    } finally {
      now.mockRestore();
      timeout.mockRestore();
    }
  });

  it('rejects when the progress callback throws a falsy value', async () => {
    let calls = 0;
    const createWorker = fakeWorkerFactory();
    await expect(buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, {
      createWorker,
      // Throws once: a fallback to the main thread would then succeed.
      onProgress: () => { calls += 1; if (calls === 1) throw null; },
    })).rejects.toBeNull();
    expect(calls).toBe(1);
  });

  it('installs its message handler only in a worker made for IDW grids', async () => {
    const host = globalThis;
    const saved = { self: host.self, WorkerGlobalScope: host.WorkerGlobalScope, hadSelf: 'self' in host };
    const handler = () => {};
    class WorkerGlobalScope {}
    host.WorkerGlobalScope = WorkerGlobalScope;
    const load = async (scope) => {
      host.self = scope;
      vi.resetModules();
      await import('../src/interpolation/idwGrid.worker.js');
      return scope.onmessage;
    };
    try {
      // The page, or another application's worker: left alone.
      expect(await load({ onmessage: handler })).toBe(handler);
      expect(await load(Object.assign(new WorkerGlobalScope(), { name: '', onmessage: handler }))).toBe(handler);
      // A worker started for IDW grids.
      const { IDW_WORKER_NAME } = await import('../src/interpolation/idwGridJob.js');
      expect(await load(Object.assign(new WorkerGlobalScope(), { name: IDW_WORKER_NAME, onmessage: null }))).toBeTypeOf('function');
    } finally {
      if (saved.hadSelf) host.self = saved.self; else delete host.self;
      if (saved.WorkerGlobalScope) host.WorkerGlobalScope = saved.WorkerGlobalScope; else delete host.WorkerGlobalScope;
      vi.resetModules();
    }
  });

  it('samples a subclass voxel by voxel, keeping its own no-data sentinel', async () => {
    class SentinelSampler extends IDWSampler {
      get nodataValue() { return -9999; }
    }
    const createWorker = vi.fn();
    const sampler = new SentinelSampler([{ x: 5, y: 5, z: 5, value: -9999 }], { searchRadius: 50 });
    const unit = { min: [0, 0, 0], max: [10, 10, 10], size: [10, 10, 10] };
    const grid = await buildVoxelGrid(sampler, unit, [1, 1, 1], { createWorker });
    expect(createWorker).not.toHaveBeenCalled();
    expect(grid.nodataMask[0]).toBe(1);
  });

  it('samples an instance with its own getValueAt voxel by voxel', async () => {
    const sampler = new IDWSampler(samples, options);
    sampler.getValueAt = () => null;
    const grid = await buildVoxelGrid(sampler, bounds, [2, 2, 2], { worker: false });
    expect(grid.nodataMask.every((m) => m === 1)).toBe(true);
  });

  it('falls back to the calling thread when a worker never acknowledges its job', async () => {
    const reference = await buildVoxelGrid(new IDWSampler(samples, options), bounds, dims, { sync: true });
    const silent = { terminated: false, terminate() { this.terminated = true; }, postMessage() {} };
    const { runIdwGridInWorker } = await import('../src/interpolation/idwWorkerClient.js');
    const sampler = new IDWSampler(samples, options);
    const job = { samples: sampler.kernelSamples, params: sampler.kernelParams, grid: { min: reference.bounds.min, voxelSize: reference.voxelSize, dims } };
    expect(await runIdwGridInWorker(job, { createWorker: async () => silent, startTimeoutMs: 20 })).toBeNull();
    expect(silent.terminated).toBe(true);
  });

  it('stops waiting for a worker that never loads, on timeout or cancellation', async () => {
    const { runIdwGridInWorker } = await import('../src/interpolation/idwWorkerClient.js');
    const sampler = new IDWSampler(samples, options);
    const job = { samples: sampler.kernelSamples, params: sampler.kernelParams, grid: { min: [0, 0, 0], voxelSize: [1, 1, 1], dims: [1, 1, 1] } };
    let late;
    const loading = () => new Promise((resolve) => { late = resolve; });
    expect(await runIdwGridInWorker(job, { createWorker: loading, startTimeoutMs: 20 })).toBeNull();
    const token = { cancelled: false };
    const pending = runIdwGridInWorker(job, { createWorker: loading, cancellationToken: token });
    token.cancelled = true;
    expect(await pending).toEqual({ cancelled: true });
    // A worker arriving afterwards is stopped, never sent the job.
    const worker = { terminated: false, terminate() { this.terminated = true; }, postMessage: vi.fn() };
    late(worker);
    await new Promise((resolve) => setTimeout(resolve));
    expect(worker.terminated).toBe(true);
    expect(worker.postMessage).not.toHaveBeenCalled();
  });

  it('posts only the final progress message when no callback is given', () => {
    const sampler = new IDWSampler(samples, options);
    const job = { samples: sampler.kernelSamples, params: sampler.kernelParams, grid: { min: [0, 0, 0], voxelSize: [1, 1, 1], dims: [2, 2, 5] } };
    const quiet = [];
    runIdwGridJob(job, (m) => quiet.push(m.type));
    expect(quiet).toEqual(['started', 'progress', 'done']);
    const verbose = [];
    runIdwGridJob({ ...job, progress: true }, (m) => verbose.push(m.type));
    expect(verbose.filter((t) => t === 'progress')).toHaveLength(5);
  });

  it('skips the holes of a sparse sample array', () => {
    const sparse = new Array(3);
    sparse[1] = { x: 1, y: 1, z: 1, value: 10 };
    const sampler = new IDWSampler(sparse, { searchRadius: 50 });
    expect(sampler.getValueAt(5, 5, 5)).toBe(10);
  });

  it('can be queried when frozen', () => {
    const sampler = Object.freeze(new IDWSampler(samples, options));
    expect(Number.isFinite(sampler.getValueAt(50, 50, 20)) || Number.isNaN(sampler.getValueAt(50, 50, 20))).toBe(true);
    expect(() => sampler.getValueAt(10, 10, 10)).not.toThrow();
  });

  it('does not call a subclass setSamples from the constructor', () => {
    class TrackingSampler extends IDWSampler {
      #count = 0;
      setSamples(samples) { this.#count += 1; super.setSamples(samples); }
      get count() { return this.#count; }
    }
    const sampler = new TrackingSampler([{ x: 0, y: 0, z: 0, value: 1 }], { searchRadius: 5 });
    expect(sampler.count).toBe(0);
    sampler.setSamples([{ x: 0, y: 0, z: 0, value: 2 }]);
    expect(sampler.getValueAt(0, 0, 0)).toBe(2);
  });

  it('keeps other samplers on the calling thread', async () => {
    const createWorker = vi.fn();
    const sampler = { getValueAt: () => 1, nodataValue: NaN };
    const grid = await buildVoxelGrid(sampler, bounds, [2, 2, 2], { createWorker });
    expect(createWorker).not.toHaveBeenCalled();
    expect(Array.from(grid.values)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
  });
});
