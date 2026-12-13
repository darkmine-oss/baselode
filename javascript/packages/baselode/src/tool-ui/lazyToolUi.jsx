/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { Suspense, lazy } from 'react';

/**
 * Wrap a heavy Tool UI so its module loads on first render.
 *
 * The contract registry uses this so that apps rendering only 2D plot
 * results never download three.js (3D scene) or the raster viewer. The
 * wrapper owns its Suspense boundary, so callers render it like any other
 * component, and reserves the component's height while the chunk loads.
 *
 * @param {Function} load - Returns a promise for the component's module
 * @param {string} exportName - Named export holding the component
 * @param {number} defaultHeight - Height reserved when `props.height` is unset
 * @param {number} [minHeight=0] - Smallest height the loaded component takes
 * @returns {Function} React component taking the wrapped component's props
 */
function lazyToolUi(load, exportName, defaultHeight, minHeight = 0) {
  const Impl = lazy(() => load().then((module) => ({ default: module[exportName] })));
  function LazyToolUi(props) {
    return (
      <Suspense
        fallback={(
          <section
            className="baselode-tool-ui-loading"
            aria-busy="true"
            style={{ minHeight: Math.max(props.height ?? defaultHeight, minHeight) }}
          />
        )}
      >
        <Impl {...props} />
      </Suspense>
    );
  }
  LazyToolUi.displayName = `Lazy(${exportName})`;
  return LazyToolUi;
}

export const LazyBaselode3DSceneToolUI = lazyToolUi(
  () => import('./Baselode3DSceneToolUI.jsx'),
  'Baselode3DSceneToolUI',
  520,
  // `.baselode-tool-3d-scene__viewport` has a 320px minimum height.
  320,
);

export const LazyBaselodeGeophysicsRasterToolUI = lazyToolUi(
  () => import('./BaselodeGeophysicsRasterToolUI.jsx'),
  'BaselodeGeophysicsRasterToolUI',
  360,
);
