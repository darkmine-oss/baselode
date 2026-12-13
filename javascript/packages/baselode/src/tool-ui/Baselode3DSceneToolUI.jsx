/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useEffect, useRef, useState } from 'react';
import Baselode3DScene from '../viz/baselode3dScene.js';
import { createRasterOverlay } from '../viz/rasterOverlayScene.js';
import { getToolUiThemeName, getToolUiThemeStyle } from './theme.js';

// Shared defaults: a new [] on every render would re-apply the content.
const NO_STRIP_LOGS = [];
const NO_RASTER_OVERLAYS = [];

export function Baselode3DSceneToolUI({
  id,
  title,
  subtitle,
  height = 520,
  background = 'white',
  controlMode = 'orbit',
  drillholes,
  stripLogs = NO_STRIP_LOGS,
  structuralDiscs,
  blocks,
  rasterOverlays = NO_RASTER_OVERLAYS,
  camera,
}) {
  const containerRef = useRef(null);
  const [scene, setScene] = useState(null);
  const [renderError, setRenderError] = useState('');

  // One scene, and one WebGL context, per mount. Props are applied to it
  // through its setters below rather than by rebuilding it.
  useEffect(() => {
    const target = containerRef.current;
    if (!target) return undefined;
    const created = new Baselode3DScene();
    try {
      created.init(target);
    } catch (err) {
      reportError(setRenderError, err);
      created.dispose();
      return undefined;
    }
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => created.resize())
      : null;
    resizeObserver?.observe(target);
    setScene(created);
    return () => {
      resizeObserver?.disconnect();
      setScene(null);
      created.dispose();
    };
  }, []);

  useEffect(() => {
    if (scene) applySafely(setRenderError, () => scene.setBackground(background));
  }, [scene, background]);

  useEffect(() => {
    if (scene) applySafely(setRenderError, () => scene.setControlMode(controlMode));
  }, [scene, controlMode]);

  // Scene content, in the order the camera framing expects: the last of
  // drillholes or blocks sets the bounds that fitting uses.
  useEffect(() => {
    if (!scene) return;
    applySafely(setRenderError, () => {
      scene.lastBounds = null;
      const holes = drillholes?.holes || [];
      if (holes.length) {
        scene.setDrillholes(holes, drillholes?.options || {});
      } else {
        scene.clearDrillholes();
      }
      if (holes.length && stripLogs.length) {
        scene.setStripLogs(holes, stripLogs);
      } else {
        scene.clearStripLogs();
      }
      scene.setStructuralDiscs(structuralDiscs?.structures || [], holes, structuralDiscs?.options || {});
      if (structuralDiscs?.visible !== undefined) {
        scene.setStructuralDiscsVisible(structuralDiscs.visible);
      }
      if (blocks?.data?.length) {
        scene.setBlocks(blocks.data, blocks.selectedProperty, blocks.stats || {}, blocks.options || {});
      } else {
        scene.setBlocks(null);
      }
    });
  }, [scene, drillholes, stripLogs, structuralDiscs, blocks]);

  // Camera: applied when its values change (a new object with equal values
  // does nothing) and re-applied when the content, and so its bounds, change.
  const cameraKey = JSON.stringify(camera ?? null);
  useEffect(() => {
    if (!scene) return;
    const view = JSON.parse(cameraKey);
    applySafely(setRenderError, () => {
      if (view?.viewState) {
        scene.setViewState(view.viewState);
      } else if (view?.fitToBounds !== false) {
        scene.focusOnLastBounds(view?.focusPadding || 1.2);
      }
    });
  }, [scene, cameraKey, drillholes, stripLogs, structuralDiscs, blocks]);

  useEffect(() => {
    if (!scene || !rasterOverlays.length) return undefined;
    let cancelled = false;
    const added = [];
    (async () => {
      try {
        for (const overlay of rasterOverlays) {
          const layer = await createRasterOverlay(overlay);
          if (cancelled) {
            layer.mesh?.geometry?.dispose?.();
            layer.mesh?.material?.dispose?.();
            layer.texture?.dispose?.();
            return;
          }
          scene.addRasterOverlay(layer);
          added.push(layer.id);
        }
      } catch (err) {
        if (!cancelled) reportError(setRenderError, err);
      }
    })();
    return () => {
      cancelled = true;
      for (const layerId of added) scene.removeRasterOverlay(layerId);
    };
  }, [scene, rasterOverlays]);

  return (
    <article
      className="baselode-tool-3d-scene"
      data-tool-ui-id={id}
      data-baselode-theme={getToolUiThemeName(background)}
      style={getToolUiThemeStyle(background)}
    >
      {(title || subtitle) && (
        <header className="baselode-tool-3d-scene__header">
          {title && <h3>{title}</h3>}
          {subtitle && <p>{subtitle}</p>}
        </header>
      )}
      {renderError && (
        <div className="baselode-tool-3d-scene__error">Scene error: {renderError}</div>
      )}
      <div
        className="baselode-tool-3d-scene__viewport"
        ref={containerRef}
        style={{ height }}
      />
    </article>
  );
}

function reportError(setRenderError, err) {
  console.error('Baselode 3D Tool UI render error', err);
  setRenderError(err?.message || '3D scene render error');
}

function applySafely(setRenderError, apply) {
  try {
    apply();
  } catch (err) {
    reportError(setRenderError, err);
  }
}
