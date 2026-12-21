/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Drillhole collars on a map, drawn with the MapLibre module the app gives
// setBaselodeMapLibre. The contract registry loads this module only when a
// collar map is shown (see lazyToolUi.jsx).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  collarMapStyle,
  prepareCollarMap,
  styleAttributions,
} from '../viz/collarMap.js';
import { LegendChips } from './LegendChips.jsx';
import { getBaselodeMapLibre, onBaselodeMapLibre } from './maplibre.js';
import { getToolUiThemeName, getToolUiThemeStyle, useToolUiTemplate } from './theme.js';

const COLLARS = 'baselode-collars';
const TRACES = 'baselode-traces';
const FIT_PADDING = 36;
const FIT_MAX_ZOOM = 16;
const MAX_TOOLTIP_PROPERTIES = 6;
const LABEL_FONT = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
const COORDINATE_KEYS = new Set(['id', 'x', 'y']);

/**
 * Whether *ref*'s element is in or near the viewport, latched once true.
 * Each map holds a WebGL context and browsers allow only a few, so a chat
 * with many maps creates each one only when the user scrolls to it.
 */
function useNearViewport(ref) {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near) return undefined;
    const element = ref.current;
    if (!element) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setNear(true);
        observer.disconnect();
      }
    }, { rootMargin: '200px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near, ref]);
  return near;
}

function useMapLibre() {
  return useSyncExternalStore(onBaselodeMapLibre, getBaselodeMapLibre, getBaselodeMapLibre);
}

function sameBounds(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Credits as plain text: tile sources may give them as HTML.
function plainText(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&copy;/g, '©').replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

// The credits of the map's sources, including those a source read from its
// TileJSON after the style loaded.
function mapCredits(map) {
  const sources = map.getStyle()?.sources || {};
  const live = {};
  Object.keys(sources).forEach((id) => {
    const attribution = map.getSource(id)?.attribution ?? sources[id]?.attribution;
    if (attribution) live[id] = { attribution };
  });
  return styleAttributions({ sources: live }).map(plainText).filter(Boolean);
}

function hiddenFilter(hidden) {
  return hidden.size ? ['!', ['in', ['get', 'legendKey'], ['literal', [...hidden]]]] : null;
}

function formatCoordinate(value, geographic) {
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return geographic ? number.toFixed(5) : number.toFixed(1);
}

function formatValue(value) {
  if (typeof value === 'number') {
    return Math.abs(value) >= 1 || value === 0 ? `${+value.toFixed(2)}` : `${+value.toPrecision(4)}`;
  }
  return String(value);
}

// The rows a tooltip lists for a collar: coordinates, then the coloured
// and sized properties, then the others.
function tooltipRows(collar, { geographic, colorBy, sizeBy }) {
  const rows = [
    [geographic ? 'Longitude' : 'Easting', formatCoordinate(collar.x, geographic)],
    [geographic ? 'Latitude' : 'Northing', formatCoordinate(collar.y, geographic)],
  ];
  const keys = [colorBy, sizeBy, ...Object.keys(collar)]
    .filter((key, index, all) => key && !COORDINATE_KEYS.has(key) && all.indexOf(key) === index)
    .filter((key) => collar[key] != null && collar[key] !== '' && typeof collar[key] !== 'object');
  keys.slice(0, MAX_TOOLTIP_PROPERTIES).forEach((key) => rows.push([key, formatValue(collar[key])]));
  return rows;
}

// Hole ids beside the collars, on a canvas over the map, skipping any label
// that would overlap one already drawn.
function drawLabels(map, canvas, features, hidden, ink, halo) {
  const container = map.getContainer();
  const width = container.clientWidth;
  const height = container.clientHeight;
  const ratio = globalThis.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.font = LABEL_FONT;
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  context.lineWidth = 3;
  context.strokeStyle = halo;
  context.fillStyle = ink;
  const placed = [];
  // MapLibre draws a collar on the world copy nearest the view's centre.
  const centre = map.getCenter?.()?.lng ?? 0;
  features.forEach((feature) => {
    if (hidden.has(feature.properties.legendKey)) return;
    const [longitude, latitude] = feature.geometry.coordinates;
    const point = map.project([longitude + 360 * Math.round((centre - longitude) / 360), latitude]);
    const text = feature.properties.holeId;
    const left = point.x + feature.properties.radius + 3;
    const box = { left, right: left + context.measureText(text).width, top: point.y - 7, bottom: point.y + 7 };
    if (box.right < 0 || box.left > width || box.bottom < 0 || box.top > height) return;
    if (placed.some((other) => box.left < other.right && box.right > other.left
      && box.top < other.bottom && box.bottom > other.top)) return;
    placed.push(box);
    context.strokeText(text, left, point.y);
    context.fillText(text, left, point.y);
  });
}

/**
 * Drillhole collars in plan on a map, coloured or sized by a property, with
 * optional hole traces and labels. Hovering a collar shows its values;
 * clicking it calls `onHoleClick({ holeId, x, y })`.
 *
 * `basemap` is 'satellite' (the default), 'none', a MapLibre style URL or
 * a style object. Tile credits sit behind a small button in the corner,
 * shown until the user first moves the map. The app gives the MapLibre
 * module once with setBaselodeMapLibre.
 */
export function BaselodeCollarMapToolUI({
  title,
  subtitle,
  collars = [],
  crs,
  colorBy,
  colourMap,
  sizeBy,
  labels,
  traces,
  basemap,
  height = 360,
  onHoleClick,
}) {
  const maplibregl = useMapLibre();
  const [rootRef, template] = useToolUiTemplate(undefined);
  const theme = getToolUiThemeName(template);
  const palette = getToolUiThemeStyle(theme);
  const background = palette['--baselode-tool-panel'];
  const viewportRef = useRef(null);
  const containerRef = useRef(null);
  const labelCanvasRef = useRef(null);
  const mapRef = useRef(null);
  const fittedRef = useRef(null);
  const sentRef = useRef(null);
  const tooltipRef = useRef(null);
  const clearHoverRef = useRef(() => setHover(null));
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState(null);
  const failedStyleRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [hover, setHover] = useState(null);
  const [credits, setCredits] = useState([]);
  // Credits start folded to their i button, so they cover no collars.
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [hidden, setHidden] = useState(() => new Set());
  const near = useNearViewport(viewportRef);

  const prepared = useMemo(
    () => prepareCollarMap({ collars, crs, colorBy, colourMap, sizeBy, traces }),
    [collars, crs, colorBy, colourMap, sizeBy, traces],
  );
  const showLabels = labels ?? (prepared.collars?.features.length ?? 0) <= 30;
  // The theme's background is painted on the map in place, so a theme
  // change keeps the user's view.
  const backgroundRef = useRef(background);
  backgroundRef.current = background;
  const style = useMemo(() => collarMapStyle(basemap, backgroundRef.current), [basemap]);

  // Another basemap from the host replaces one that failed to load.
  useEffect(() => {
    if (failedStyleRef.current !== null && failedStyleRef.current !== style) {
      failedStyleRef.current = null;
      setFailure(null);
    }
  }, [style]);

  // A new legend starts with every entry shown.
  const legendItems = prepared.legend?.items;
  useEffect(() => setHidden(new Set()), [legendItems]);

  // Handlers read the latest props without re-creating the map.
  const latest = useRef({});
  latest.current = { prepared, hidden, showLabels, onHoleClick, collars, palette };

  const redrawLabels = useCallback(() => {
    const map = mapRef.current;
    const canvas = labelCanvasRef.current;
    if (!map || !canvas) return;
    const { prepared: current, hidden: off, showLabels: on, palette: colours } = latest.current;
    if (!on || !current.collars) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    drawLabels(map, canvas, current.collars.features, off,
      colours['--baselode-tool-ink'], colours['--baselode-tool-panel']);
  }, []);

  const fit = useCallback((animate) => {
    const map = mapRef.current;
    const bounds = latest.current.prepared.bounds;
    if (!map || !bounds) return;
    map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, animate });
    fittedRef.current = bounds;
  }, []);

  // The collar a map feature stands for, when it is still in the result.
  const collarOf = useCallback((feature) => {
    const { collars: rows } = latest.current;
    const { holeId, row } = feature.properties;
    const collar = rows[row];
    if (collar && String(collar.id) === holeId) return { collar, row };
    const index = rows.findIndex((candidate) => String(candidate?.id) === holeId);
    return index < 0 ? null : { collar: rows[index], row: index };
  }, []);

  // Create the map once the card is near the viewport. Another basemap, or
  // trying again after a failure, makes a new map.
  useEffect(() => {
    if (!near || !maplibregl || failure || prepared.error || !containerRef.current) return undefined;
    const container = containerRef.current;
    const initialBounds = latest.current.prepared.bounds;
    let map;
    try {
      map = new maplibregl.Map({
        container,
        style,
        bounds: initialBounds,
        fitBoundsOptions: { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM },
        attributionControl: false,
        boxZoom: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
    } catch (error) {
      setFailure('This browser could not draw the map (it needs WebGL).');
      return undefined;
    }
    mapRef.current = map;
    fittedRef.current = initialBounds;
    map.touchZoomRotate?.disableRotation?.();
    setCreditsOpen(false);
    let styleLoaded = false;

    const showCredits = () => {
      const next = mapCredits(map);
      setCredits((current) => (current.join('\n') === next.join('\n') ? current : next));
    };

    // The collars go on as soon as the style is ready, without waiting
    // for basemap tiles.
    map.on('style.load', () => {
      if (styleLoaded) return;
      styleLoaded = true;
      const { prepared: current } = latest.current;
      sentRef.current = current;
      map.addSource(TRACES, { type: 'geojson', data: current.traces });
      map.addSource(COLLARS, { type: 'geojson', data: current.collars });
      map.addLayer({
        id: TRACES,
        type: 'line',
        source: TRACES,
        paint: { 'line-color': ['get', 'colour'], 'line-width': 2, 'line-opacity': 0.9 },
      });
      // Collars shrink as the map zooms out, so thousands stay apart at a
      // regional view; a thin dark edge keeps each one distinct.
      map.addLayer({
        id: COLLARS,
        type: 'circle',
        source: COLLARS,
        paint: {
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            4, ['*', ['get', 'radius'], 0.4],
            8, ['*', ['get', 'radius'], 0.6],
            12, ['get', 'radius'],
          ],
          'circle-color': ['get', 'colour'],
          'circle-stroke-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#ffffff', '#1a1714'],
          'circle-stroke-width': [
            'case', ['boolean', ['feature-state', 'hover'], false], 2,
            ['interpolate', ['linear'], ['zoom'], 4, 0.5, 8, 1, 12, 1.5],
          ],
        },
      });
      // The result may have changed while the style loaded.
      if (!sameBounds(current.bounds, initialBounds)) fit(false);
      showCredits();
      setReady(true);
    });
    map.on('load', showCredits);
    map.on('sourcedata', (event) => {
      if (event?.sourceDataType === 'metadata') showCredits();
    });
    // A style that fails to load leaves nothing to draw on. Once it has
    // loaded, a failed sprite, glyph or tile leaves only a gap.
    map.on('error', (event) => {
      if (!styleLoaded && !event?.sourceId && !event?.tile) {
        failedStyleRef.current = style;
        setFailure('The basemap could not be loaded.');
      }
    });
    map.on('render', redrawLabels);
    map.on('webglcontextlost', () => {
      setFailure('The map stopped drawing because the browser ran out of graphics memory.');
    });

    let hovered = null;
    const setHovered = (featureId) => {
      if (hovered != null) map.setFeatureState({ source: COLLARS, id: hovered }, { hover: false });
      hovered = featureId;
      if (hovered != null) map.setFeatureState({ source: COLLARS, id: hovered }, { hover: true });
    };
    map.on('mousemove', COLLARS, (event) => {
      const feature = event.features?.[0];
      const found = feature && collarOf(feature);
      if (!found) return;
      map.getCanvas().style.cursor = 'pointer';
      setHovered(feature.id);
      setHover({ row: found.row, x: event.point.x, y: event.point.y });
    });
    const clearHover = () => {
      setHovered(null);
      setHover(null);
    };
    map.on('mouseleave', COLLARS, () => {
      map.getCanvas().style.cursor = '';
      clearHover();
    });
    // A tooltip stays where it was shown, so it goes when the view moves.
    map.on('movestart', clearHover);
    clearHoverRef.current = clearHover;
    map.on('click', COLLARS, (event) => {
      const feature = event.features?.[0];
      const found = feature && collarOf(feature);
      if (!found) return;
      // A tap on a touch screen shows the tooltip, as hovering does.
      setHover({ row: found.row, x: event.point.x, y: event.point.y });
      latest.current.onHoleClick?.({ holeId: String(found.collar.id), x: found.collar.x, y: found.collar.y });
    });
    map.on('click', (event) => {
      const onCollar = map.getLayer(COLLARS)
        && map.queryRenderedFeatures?.(event.point, { layers: [COLLARS] })?.length;
      if (!onCollar) clearHover();
    });
    // Credits opened with the i button fold away once the user moves the map.
    const fold = (event) => {
      if (event?.originalEvent) setCreditsOpen(false);
    };
    map.on('dragstart', fold);
    map.on('zoomstart', fold);
    map.on('wheel', fold);

    return () => {
      mapRef.current = null;
      sentRef.current = null;
      setReady(false);
      setHover(null);
      map.remove();
    };
    // The map is made again only for a new style, MapLibre or attempt; data
    // changes go to its sources.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, maplibregl, style, failure, attempt, prepared.error, redrawLabels, fit, collarOf]);

  // New collars or traces: replace the sources' data, and fit the view when
  // their extent changed.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || prepared.error || sentRef.current === prepared) return;
    sentRef.current = prepared;
    map.getSource(COLLARS)?.setData(prepared.collars);
    map.getSource(TRACES)?.setData(prepared.traces);
    clearHoverRef.current();
    if (!sameBounds(prepared.bounds, fittedRef.current)) fit(false);
    redrawLabels();
  }, [ready, prepared, fit, redrawLabels]);

  useEffect(() => {
    const map = mapRef.current;
    if (ready && map?.getLayer?.('baselode-background')) {
      map.setPaintProperty('baselode-background', 'background-color', background);
    }
    redrawLabels();
  }, [ready, background, redrawLabels]);

  // Legend toggles hide collars and their traces.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const filter = hiddenFilter(hidden);
    [COLLARS, TRACES].forEach((layer) => map.setFilter(layer, filter));
    clearHoverRef.current();
    redrawLabels();
  }, [ready, hidden, redrawLabels]);

  useEffect(() => {
    redrawLabels();
  }, [showLabels, redrawLabels]);

  const toggle = useCallback((item) => {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(item.key)) next.delete(item.key);
      else next.add(item.key);
      return next;
    });
  }, []);

  const hoveredCollar = hover ? collars[hover.row] : null;
  // The tooltip opens beside the collar, on whichever side it fits, and
  // stays inside the map.
  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    const viewport = viewportRef.current;
    if (!hover || !tooltip?.style || !viewport) return;
    const place = (at, size, room) => {
      const after = at + 12;
      const before = at - 12 - size;
      const start = after + size <= room - 4 || before < 4 ? after : before;
      return Math.max(4, Math.min(start, room - size - 4));
    };
    tooltip.style.left = `${place(hover.x, tooltip.offsetWidth, viewport.clientWidth)}px`;
    tooltip.style.top = `${place(hover.y, tooltip.offsetHeight, viewport.clientHeight)}px`;
  }, [hover]);

  const message = prepared.error || failure
    || (maplibregl ? null : 'Collar maps need MapLibre: the app passes it to setBaselodeMapLibre (see the Baselode guide).');
  const skippedNote = !prepared.error && prepared.skipped
    ? `${prepared.skipped} ${prepared.skipped === 1 ? 'collar has' : 'collars have'} no coordinates on the map and ${prepared.skipped === 1 ? 'is' : 'are'} not shown.`
    : null;

  return (
    <section
      ref={rootRef}
      className="baselode-tool baselode-tool-collar-map"
      data-baselode-theme={theme}
    >
      {(title || subtitle) && (
        <header className="baselode-tool__header">
          {title && <h3 className="baselode-tool__title">{title}</h3>}
          {subtitle && <p className="baselode-tool__subtitle">{subtitle}</p>}
        </header>
      )}
      <div
        ref={viewportRef}
        className="baselode-tool-collar-map__viewport"
        style={{ height }}
        aria-label={title ? `${title} map` : 'Collar map'}
        role="region"
      >
        {message ? (
          <div className="baselode-tool-collar-map__message" role="status">
            <p>{message}</p>
            {failure && !prepared.error && (
              <button
                type="button"
                onClick={() => {
                  setFailure(null);
                  setAttempt((count) => count + 1);
                }}
              >
                Try again
              </button>
            )}
          </div>
        ) : (
          <>
            <div ref={containerRef} className="baselode-tool-collar-map__map" />
            <canvas ref={labelCanvasRef} className="baselode-tool-collar-map__labels" aria-hidden="true" />
            <div className="baselode-tool-collar-map__buttons">
              <button type="button" title="Show every collar" aria-label="Show every collar" onClick={() => fit(true)}>⤢</button>
            </div>
            {credits.length > 0 && (
              <div className={`baselode-tool-collar-map__credits${creditsOpen ? ' is-open' : ''}`}>
                {creditsOpen && <span>{credits.join(' · ')}</span>}
                <button
                  type="button"
                  aria-label={creditsOpen ? 'Hide map credits' : 'Show map credits'}
                  aria-expanded={creditsOpen}
                  title="Map credits"
                  onClick={() => setCreditsOpen((open) => !open)}
                >
                  i
                </button>
              </div>
            )}
            {hoveredCollar && (
              <div
                ref={tooltipRef}
                className="baselode-tool-collar-map__tooltip"
                role="tooltip"
              >
                <strong>{String(hoveredCollar.id)}</strong>
                <dl>
                  {tooltipRows(hoveredCollar, { geographic: prepared.geographic, colorBy, sizeBy }).map(([key, value]) => (
                    <div key={key}><dt>{key}</dt><dd>{value}</dd></div>
                  ))}
                </dl>
              </div>
            )}
          </>
        )}
      </div>
      {skippedNote && <p className="baselode-tool-collar-map__note">{skippedNote}</p>}
      {prepared.legend?.items.length > 0 && (
        <div className="baselode-tool-collar-map__legend">
          <LegendChips
            title={prepared.legend.title}
            items={prepared.legend.items}
            hidden={hidden}
            onToggle={toggle}
          />
        </div>
      )}
    </section>
  );
}
