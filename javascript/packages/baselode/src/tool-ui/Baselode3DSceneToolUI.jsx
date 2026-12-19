/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Baselode3DScene from '../viz/baselode3dScene.js';
import { createRasterOverlay } from '../viz/rasterOverlayScene.js';
import { calculatePropertyStats } from '../data/blockModelLoader.js';
import { getToolUiThemeName, useToolUiSceneBackground } from './theme.js';

// Shared defaults: a new [] on every render would re-apply the content.
const NO_STRIP_LOGS = [];
const NO_RASTER_OVERLAYS = [];

// The colour scale for the selected block property: the payload's when it
// names a type or gives categories or a range, otherwise the library's own
// calculation from the rows.
export function resolveBlockStats(blocks) {
  const given = blocks?.stats || {};
  const hasRange = Number.isFinite(given.min) && Number.isFinite(given.max);
  // Complete stats are used as given.
  if (given.type === 'numeric' && hasRange) return given;
  if (given.type === 'categorical' && Array.isArray(given.categories)) return given;
  if (given.type !== 'categorical' && hasRange) return { ...given, type: 'numeric' };
  if (given.type !== 'numeric') {
    if (Array.isArray(given.categories)) return { ...given, type: 'categorical' };
    // Python's BlockModel.attribute_stats() gives value_counts instead.
    if (given.value_counts && typeof given.value_counts === 'object') {
      return { ...given, type: 'categorical', categories: Object.keys(given.value_counts) };
    }
  }
  return deriveBlockStats(blocks?.data || [], blocks?.selectedProperty, given.type);
}

// From the rows, treating numeric text ('1.0') as numbers unless the payload
// asked for a categorical scale.
function deriveBlockStats(data, property, type) {
  const stats = calculatePropertyStats(data, property);
  if (stats.type !== 'categorical' || type === 'categorical' || !stats.values.length) return stats;
  const numbers = stats.values.map((value) => (typeof value === 'string' ? Number(value.trim()) : value));
  if (!numbers.every((value) => typeof value === 'number' && Number.isFinite(value))) return stats;
  return calculatePropertyStats(numbers.map((value) => ({ value })), 'value');
}

// Holes whose points lack a measured depth get one along the trace from the
// collar, as the tube geometry does, so structural discs and strip logs,
// which are placed by md, land where the holes are drawn.
export function withMeasuredDepths(holes) {
  return holes.map((hole) => {
    const points = Array.isArray(hole?.points) ? hole.points : [];
    if (points.every((point) => Number.isFinite(point?.md))) return hole;
    let depth = Number.isFinite(points[0]?.md) ? points[0].md : 0;
    return {
      ...hole,
      points: points.map((point, i) => {
        if (i > 0) {
          const previous = points[i - 1];
          depth += Math.hypot(point.x - previous.x, point.y - previous.y, point.z - previous.z);
        }
        return { ...point, md: depth };
      }),
    };
  });
}

export function Baselode3DSceneToolUI({
  id,
  title,
  subtitle,
  height = 520,
  background: backgroundProp,
  controlMode = 'orbit',
  drillholes,
  stripLogs = NO_STRIP_LOGS,
  structuralDiscs,
  blocks,
  rasterOverlays = NO_RASTER_OVERLAYS,
  camera,
  onHoleClick,
  onStructureClick,
  onBlockClick,
}) {
  const [rootRef, background] = useToolUiSceneBackground(backgroundProp);
  // The committed click callbacks, read by handlers registered once per scene.
  const clickCallbacks = useRef({ onHoleClick, onStructureClick, onBlockClick });
  useEffect(() => {
    clickCallbacks.current = { onHoleClick, onStructureClick, onBlockClick };
  });
  const containerRef = useRef(null);
  const [scene, setScene] = useState(null);
  // Errors per effect, so one recovering clears only its own message.
  const [errors, setErrors] = useState({});
  const report = useCallback((source, err) => {
    if (err) console.error('Baselode 3D Tool UI render error', err);
    const message = err ? err.message || '3D scene render error' : null;
    setErrors((current) => (current[source] === message ? current : { ...current, [source]: message }));
  }, []);
  const renderError = Object.values(errors).find(Boolean) || '';

  // One scene, and one WebGL context, per mount. Props are applied to it
  // through its setters below rather than by rebuilding it.
  useEffect(() => {
    const target = containerRef.current;
    if (!target) return undefined;
    const created = new Baselode3DScene();
    try {
      created.init(target);
    } catch (err) {
      report('init', err);
      created.dispose();
      return undefined;
    }
    report('init', null);
    created.setDrillholeClickHandler((hit) => {
      if (hit?.type === 'structure') {
        const { type, ...structure } = hit;
        clickCallbacks.current.onStructureClick?.(structure);
        return;
      }
      clickCallbacks.current.onHoleClick?.({
        holeId: hit.holeId,
        project: hit.project ?? null,
        md: Number.isFinite(hit.md) ? hit.md : null,
        point: hit.point,
      });
    });
    created.setBlockClickHandler((block) => {
      clickCallbacks.current.onBlockClick?.({ block });
    });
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
  }, [report]);

  useEffect(() => {
    if (scene) report('background', attempt(() => scene.setBackground(background)));
  }, [scene, background, report]);

  useEffect(() => {
    if (scene) report('controlMode', attempt(() => scene.setControlMode(controlMode)));
  }, [scene, controlMode, report]);

  // Scene content, in the order the camera framing expects: the last of
  // drillholes or blocks sets the bounds that fitting uses. Each layer is
  // applied on its own, so one failing still clears or replaces the rest.
  useEffect(() => {
    if (!scene) return;
    const given = drillholes?.holes || [];
    let holes = given;
    const failures = [
      attempt(() => { holes = withMeasuredDepths(given); }),
      // The viewport may have changed size in this same render, before the
      // ResizeObserver reports it: sizes and fits use the current one.
      attempt(() => scene.resize()),
      // The selected mesh may be about to be replaced.
      attempt(() => scene.selectObject(null)),
      attempt(() => scene.resetBounds()),
      attempt(() => {
        if (holes.length) scene.setDrillholes(holes, drillholes?.options || {});
        else scene.clearDrillholes();
      }),
      attempt(() => {
        if (holes.length && stripLogs.length) scene.setStripLogs(holes, stripLogs);
        else scene.clearStripLogs();
      }),
      attempt(() => {
        scene.setStructuralDiscs(structuralDiscs?.structures || [], holes, structuralDiscs?.options || {});
        if (structuralDiscs?.visible !== undefined) scene.setStructuralDiscsVisible(structuralDiscs.visible);
      }),
      attempt(() => {
        if (blocks?.data?.length) {
          scene.setBlocks(
            blocks.data,
            blocks.selectedProperty,
            resolveBlockStats(blocks),
            blocks.options || {},
          );
        } else {
          scene.setBlocks(null);
        }
      }),
    ];
    report('content', failures.find(Boolean) || null);
  }, [scene, drillholes, stripLogs, structuralDiscs, blocks, report]);

  // Camera: applied when its values change (a new object with equal values,
  // in any key order, does nothing) and re-applied when the content, and so
  // its bounds, change.
  const cameraKey = stableKey(camera ?? null);
  useEffect(() => {
    if (!scene) return;
    const view = JSON.parse(cameraKey);
    report('camera', attempt(() => {
      scene.resize();
      // Views and fits are meant for the perspective camera a new scene has.
      if (scene.getProjection() === 'orthographic') scene.setProjection('perspective');
      if (view?.viewState) {
        scene.setViewState(view.viewState);
      } else if (!scene.lastBounds) {
        // Nothing to frame (no content, or rasters alone): the starting view.
        scene.resetView();
      } else if (view?.fitToBounds !== false) {
        scene.focusOnLastBounds(view?.focusPadding || 1.2);
      } else {
        // Fitting turned off: a fit still animating stops where it is.
        scene.stopCameraAnimation();
      }
    }));
  }, [scene, cameraKey, drillholes, stripLogs, structuralDiscs, blocks, report]);

  useEffect(() => {
    if (!scene) return undefined;
    report('rasters', null);
    if (!rasterOverlays.length) return undefined;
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
        if (!cancelled) report('rasters', err);
      }
    })();
    return () => {
      cancelled = true;
      for (const layerId of added) scene.removeRasterOverlay(layerId);
    };
  }, [scene, rasterOverlays, report]);

  return (
    <article
      ref={rootRef}
      className="baselode-tool baselode-tool-3d-scene"
      data-tool-ui-id={id}
      data-baselode-theme={getToolUiThemeName(background)}
    >
      {(title || subtitle) && (
        <header className="baselode-tool__header baselode-tool-3d-scene__header">
          {title && <h3 className="baselode-tool__title">{title}</h3>}
          {subtitle && <p className="baselode-tool__subtitle">{subtitle}</p>}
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

/** Run `apply`; the error it throws, or null. */
function attempt(apply) {
  try {
    apply();
    return null;
  } catch (err) {
    return err;
  }
}

/** JSON with object keys sorted, so equal values give equal keys. */
function stableKey(value) {
  return JSON.stringify(value, (key, inner) => (
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.keys(inner).sort().map((k) => [k, inner[k]]))
      : inner
  ));
}
