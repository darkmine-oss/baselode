/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// The collar map draws with MapLibre, which the app passes in. Baselode
// never imports maplibre-gl itself, so apps without maps build without it,
// whatever their bundler.

let registered = null;
const listeners = new Set();

/**
 * Give the collar map Tool UI the MapLibre module to draw with, once, before
 * a collar map is shown:
 *
 *     import * as maplibregl from 'maplibre-gl';
 *     setBaselodeMapLibre(maplibregl);
 *
 * @param {object} maplibre - The maplibre-gl module (5 or later), or its
 *   default export.
 * @throws {TypeError} When it has no Map class.
 */
export function setBaselodeMapLibre(maplibre) {
  const module = maplibre?.Map ? maplibre : maplibre?.default;
  if (typeof module?.Map !== 'function') {
    throw new TypeError('setBaselodeMapLibre needs the maplibre-gl module: import * as maplibregl from \'maplibre-gl\'.');
  }
  registered = module;
  listeners.forEach((listener) => listener(module));
}

/** The registered MapLibre module, or null. */
export function getBaselodeMapLibre() {
  return registered;
}

/** Call *listener* when MapLibre is registered; returns an unsubscribe function. */
export function onBaselodeMapLibre(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
