/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Drillhole collars on a map, drawn with MapLibre. The contract registry
// loads this module only when a collar map is shown (see lazyToolUi.jsx),
// so apps that never draw one never download MapLibre.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibre from 'maplibre-gl';
import {
  collarMapStyle,
  prepareCollarMap,
  styleAttributions,
} from '../viz/collarMap.js';
import { LegendChips } from './LegendChips.jsx';
import { getToolUiThemeName, getToolUiThemeStyle, useToolUiTemplate } from './theme.js';

// maplibre-gl 6 is an ES module with named exports; 5 is a UMD bundle that
// bundlers expose as the default export.
const maplibregl = maplibre.Map ? maplibre : maplibre.default;

const COLLARS = 'baselode-collars';
const COLLAR_RIMS = 'baselode-collar-rims';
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
  features.forEach((feature) => {
    if (hidden.has(feature.properties.legendKey)) return;
    const point = map.project(feature.geometry.coordinates);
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
 * shown until the user first moves the map.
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
  const [rootRef, template] = useToolUiTemplate(undefined);
  const theme = getToolUiThemeName(template);
  const palette = getToolUiThemeStyle(theme);
  const background = palette['--baselode-tool-panel'];
  const viewportRef = useRef(null);
  const containerRef = useRef(null);
  const labelCanvasRef = useRef(null);
  const mapRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState(null);
  const [hover, setHover] = useState(null);
  const [credits, setCredits] = useState([]);
  const [creditsOpen, setCreditsOpen] = useState(true);
  const [hidden, setHidden] = useState(() => new Set());
  const near = useNearViewport(viewportRef);

  const prepared = useMemo(
    () => prepareCollarMap({ collars, crs, colorBy, colourMap, sizeBy, traces }),
    [collars, crs, colorBy, colourMap, sizeBy, traces],
  );
  const showLabels = labels ?? (prepared.collars?.features.length ?? 0) <= 30;
  const style = useMemo(() => collarMapStyle(basemap, background), [basemap, background]);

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
  }, []);

  // Create the map once the card is near the viewport; a new style (another
  // basemap, or the light or dark theme with no basemap) makes a new map.
  useEffect(() => {
    if (!near || prepared.error || !containerRef.current) return undefined;
    let map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style,
        bounds: prepared.bounds,
        fitBoundsOptions: { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM },
        attributionControl: false,
        boxZoom: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        // Scrolling the chat must not zoom the map; a click on it turns
        // wheel zoom on until the pointer leaves.
        scrollZoom: false,
      });
    } catch (error) {
      setFailure('This browser could not draw the map (it needs WebGL).');
      return undefined;
    }
    mapRef.current = map;
    map.touchZoomRotate?.disableRotation?.();
    setFailure(null);
    setCreditsOpen(true);

    map.on('load', () => {
      const { prepared: current } = latest.current;
      map.addSource(TRACES, { type: 'geojson', data: current.traces });
      map.addSource(COLLARS, { type: 'geojson', data: current.collars });
      map.addLayer({
        id: TRACES,
        type: 'line',
        source: TRACES,
        paint: { 'line-color': ['get', 'colour'], 'line-width': 2, 'line-opacity': 0.9 },
      });
      map.addLayer({
        id: COLLAR_RIMS,
        type: 'circle',
        source: COLLARS,
        paint: {
          'circle-radius': ['+', ['get', 'radius'], 1.5],
          'circle-color': '#1f1f1f',
          'circle-opacity': 0.75,
        },
      });
      map.addLayer({
        id: COLLARS,
        type: 'circle',
        source: COLLARS,
        paint: {
          'circle-radius': ['get', 'radius'],
          'circle-color': ['get', 'colour'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2, 0],
        },
      });
      setCredits(styleAttributions(map.getStyle()));
      setReady(true);
    });
    map.on('render', redrawLabels);
    map.on('webglcontextlost', () => {
      setFailure('The map stopped drawing because the browser ran out of graphics memory. Reload the page to see it.');
    });

    let hovered = null;
    const setHovered = (featureId) => {
      if (hovered != null) map.setFeatureState({ source: COLLARS, id: hovered }, { hover: false });
      hovered = featureId;
      if (hovered != null) map.setFeatureState({ source: COLLARS, id: hovered }, { hover: true });
    };
    map.on('mousemove', COLLARS, (event) => {
      const feature = event.features?.[0];
      if (!feature) return;
      map.getCanvas().style.cursor = 'pointer';
      setHovered(feature.id);
      setHover({ row: feature.properties.row, x: event.point.x, y: event.point.y });
    });
    map.on('mouseleave', COLLARS, () => {
      map.getCanvas().style.cursor = '';
      setHovered(null);
      setHover(null);
    });
    map.on('click', COLLARS, (event) => {
      const feature = event.features?.[0];
      if (!feature) return;
      const collar = latest.current.collars[feature.properties.row];
      // A tap on a touch screen shows the tooltip, as hovering does.
      setHover({ row: feature.properties.row, x: event.point.x, y: event.point.y });
      latest.current.onHoleClick?.({ holeId: feature.properties.holeId, x: collar?.x, y: collar?.y });
    });
    map.on('click', () => map.scrollZoom.enable());
    const container = containerRef.current;
    const stopWheelZoom = () => map.scrollZoom.disable();
    container.addEventListener('mouseleave', stopWheelZoom);
    // The credits fold away once the user moves the map.
    const fold = (event) => {
      if (event?.originalEvent) setCreditsOpen(false);
    };
    map.on('dragstart', fold);
    map.on('zoomstart', fold);

    return () => {
      container.removeEventListener('mouseleave', stopWheelZoom);
      mapRef.current = null;
      setReady(false);
      setHover(null);
      map.remove();
    };
    // The map is made again only for a new style; data changes go to its sources.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, style, prepared.error, redrawLabels]);

  // New collars or traces: replace the sources' data and fit the view.
  const firstData = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || prepared.error) return;
    map.getSource(COLLARS)?.setData(prepared.collars);
    map.getSource(TRACES)?.setData(prepared.traces);
    if (firstData.current) {
      firstData.current = false;
    } else {
      fit(false);
    }
    redrawLabels();
  }, [ready, prepared, fit, redrawLabels]);

  // Legend toggles hide collars and their traces.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const filter = hiddenFilter(hidden);
    [COLLARS, COLLAR_RIMS, TRACES].forEach((layer) => map.setFilter(layer, filter));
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
  // The tooltip opens away from the edges it is near.
  const viewport = viewportRef.current;
  const tooltipShift = hover && viewport
    ? `translate(${hover.x > viewport.clientWidth * 0.6 ? 'calc(-100% - 12px)' : '12px'}, ${
      hover.y > viewport.clientHeight * 0.55 ? 'calc(-100% - 12px)' : '12px'})`
    : undefined;
  const message = prepared.error || failure;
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
          <p className="baselode-tool-collar-map__message" role="status">{message}</p>
        ) : (
          <>
            <div ref={containerRef} className="baselode-tool-collar-map__map" />
            <canvas ref={labelCanvasRef} className="baselode-tool-collar-map__labels" aria-hidden="true" />
            <div className="baselode-tool-collar-map__buttons">
              <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>+</button>
              <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>−</button>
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
                className="baselode-tool-collar-map__tooltip"
                style={{ left: hover.x, top: hover.y, transform: tooltipShift }}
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
