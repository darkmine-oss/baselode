/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { buildIdwIndex, createIdwScratch, idwValueAt } from './idwKernel.js';

/**
 * IDW interpolation options.
 *
 * @typedef {object} IDWOptions
 * @property {number}  [power=2]          - Distance exponent (higher = more local influence)
 * @property {number}  [searchRadius=50]  - Search radius in world units
 * @property {number}  [maxNeighbors]     - Maximum neighbours to use
 * @property {number}  [minNeighbors=1]   - Minimum neighbours required to produce a value
 * @property {number}  [nodataValue=NaN]  - Value returned when no neighbours are found
 * @property {number}  [epsilon=1e-10]    - Distance threshold for exact-hit detection
 * @property {number}  [cellSize]         - Hash cell size passed to SpatialHash3D
 */

/**
 * Inverse-distance weighting scalar-field sampler.
 *
 * Implements ScalarFieldSampler:
 *   getValueAt(x, y, z) → number | null
 *
 * The interpolation kernel is independent of any rendering library and can
 * therefore be reused by voxel builders, slice/section tools, and probe
 * utilities.
 *
 * @example
 * const sampler = new IDWSampler(samples, { power: 2, searchRadius: 60 });
 * const v = sampler.getValueAt(123.4, 456.7, -89.0);
 */
export class IDWSampler {
  /**
   * @param {import('./InterpSamplePoint.js').InterpSamplePoint[]} samples
   * @param {IDWOptions} [options]
   */
  constructor(samples, options = {}) {
    const {
      power        = 2,
      searchRadius = 50,
      maxNeighbors,
      minNeighbors = 1,
      nodataValue  = NaN,
      epsilon      = 1e-10,
      cellSize,
    } = options;

    this._power        = Math.max(0, Number(power));
    this._searchRadius = Math.max(0, Number(searchRadius));
    this._maxNeighbors = (maxNeighbors != null && maxNeighbors > 0) ? Math.round(maxNeighbors) : null;
    this._minNeighbors = Math.max(1, Math.round(Number(minNeighbors) || 1));
    this._nodataValue  = isFinite(nodataValue) ? nodataValue : NaN;
    this._epsilon      = Math.max(0, Number(epsilon));

    this._cellSize = cellSize ?? this._searchRadius;
    this._scratch = createIdwScratch();
    this._result = { value: NaN, hit: -1 };
    // Set here, not on first query, so a frozen sampler can still be queried.
    this._params = this.kernelParams;
    // Not this.setSamples(): a subclass override would run before its own
    // fields exist, as the original constructor never called it.
    indexSamples(this, samples);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Return the IDW-interpolated value at (x, y, z), or `nodataValue` (default
   * NaN) when no neighbours are found within the search radius.
   *
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @returns {number|null}
   */
  getValueAt(x, y, z) {
    const result = idwValueAt(this._index, this._params, x, y, z, this._scratch, this._result);
    // An exact or near-exact hit returns the sample's own value (as read by
    // setSamples, like the values interpolated between).
    return result.hit >= 0 ? this._values[result.hit] : result.value;
  }

  /**
   * The kernel parameters, for evaluating this sampler's field elsewhere
   * (see `idwKernel.js`).
   * @returns {{power: number, searchRadius: number, maxNeighbors: number|null,
   *   minNeighbors: number, nodataValue: number, epsilon: number}}
   */
  get kernelParams() {
    return {
      power: this._power,
      searchRadius: this._searchRadius,
      maxNeighbors: this._maxNeighbors,
      minNeighbors: this._minNeighbors,
      nodataValue: this._nodataValue,
      epsilon: this._epsilon,
    };
  }

  /**
   * The sample coordinates and values as typed arrays, with the hash cell
   * size, from which `buildIdwIndex()` rebuilds this sampler's index (for
   * example in a worker).
   * @returns {{xs: Float64Array, ys: Float64Array, zs: Float64Array, vs: Float64Array, cellSize: number}}
   */
  get kernelSamples() {
    const { xs, ys, zs, vs, hitVs } = this._index;
    return { xs, ys, zs, vs, hitVs, cellSize: this._index.cellSize };
  }

  /**
   * The spatial index built by {@link setSamples}, for `idwKernel.js`.
   * @returns {object}
   */
  get kernelIndex() {
    return this._index;
  }

  // ---------------------------------------------------------------------------
  // Configuration accessors (allow runtime updates without rebuild)
  // ---------------------------------------------------------------------------

  /** @param {number} power */
  setPower(power) { this._power = Math.max(0, Number(power)); this._params = this.kernelParams; }

  /** @param {number} radius */
  setSearchRadius(radius) {
    this._searchRadius = Math.max(0, Number(radius));
    this._params = this.kernelParams;
  }

  /**
   * The configured no-data sentinel.  Downstream consumers (notably
   * `buildVoxelGrid`) need to know this so they can flag voxels that
   * came back as the sentinel — when it's a finite value like
   * `-9999`, the default `!isFinite()` check would otherwise accept
   * those voxels as valid data.
   * @returns {number}
   */
  get nodataValue() {
    return this._nodataValue;
  }

  /** @param {number|null} max */
  setMaxNeighbors(max) {
    this._maxNeighbors = (max != null && max > 0) ? Math.round(max) : null;
    this._params = this.kernelParams;
  }

  /**
   * Replace all samples and rebuild the spatial index. Coordinates and
   * values are read now: call this again after changing a sample.
   * @param {import('./InterpSamplePoint.js').InterpSamplePoint[]} samples
   */
  setSamples(samples) {
    indexSamples(this, samples);
  }
}

/**
 * Read the samples into typed arrays and build the sampler's index.
 * @param {IDWSampler} sampler
 * @param {object[]} samples
 */
function indexSamples(sampler, samples) {
  // filter() drops the holes of a sparse array, which would otherwise be
  // zero-filled samples at the origin.
  const list = Array.isArray(samples) ? samples.filter(() => true) : [];
  const n = list.length;
  const xs = new Float64Array(n), ys = new Float64Array(n), zs = new Float64Array(n);
  const vs = new Float64Array(n), hitVs = new Float64Array(n);
  const values = new Array(n);
  list.forEach((pt, i) => {
    const value = pt.value;
    xs[i] = pt.x; ys[i] = pt.y; zs[i] = pt.z;
    // Weighted, null counts as 0 (as `w * null` did); returned on an exact
    // hit, it is no data, as buildVoxelGrid treated a null value.
    vs[i] = value;
    hitVs[i] = value === null ? NaN : value;
    values[i] = value;
  });
  sampler._values = values;
  sampler._index = buildIdwIndex(xs, ys, zs, vs, sampler._cellSize, hitVs);
}
