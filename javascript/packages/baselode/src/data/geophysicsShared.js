/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
// Small helpers the geophysics modules share. Python's counterparts live in
// baselode.geophysics.observations (_number, NUMERIC_BOUND).

/** Largest magnitude a portable geophysics number may have. */
export const NUMERIC_BOUND = 1e100;

/** Deep copy of a JSON value. */
export const clone = (value) => JSON.parse(JSON.stringify(value));

/** True for a finite number within ±NUMERIC_BOUND (booleans and strings are not numbers). */
export const isPortableNumber = (value) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= NUMERIC_BOUND;

/** The `producer` block geophysics reports carry. */
export function producer() {
  return { library: 'baselode', version: typeof __BASELODE_VERSION__ === 'undefined' ? 'unversioned' : __BASELODE_VERSION__, algorithm_version: 1 };
}
