/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Points, lines and polygons on a map, drawn with the MapLibre module the
// app gives setBaselodeMapLibre. The contract registry loads this module
// only when a map is shown (see lazyToolUi.jsx).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  featureName,
  mapStyle,
  prepareFeatureMap,
  styleAttributions,
  wrapLongitude,
} from '../viz/featureMap.js';
import { LegendChips } from './LegendChips.jsx';
import { getBaselodeMapLibre, onBaselodeMapLibre } from './maplibre.js';
import { getToolUiPalette, getToolUiThemeName, useToolUiTemplate } from './theme.js';

const SOURCE = 'baselode-features';
const FILLS = 'baselode-fills';
const OUTLINES = 'baselode-outlines';
const LINES = 'baselode-lines';
const LINE_HITS = 'baselode-line-hits';
const POINTS = 'baselode-points';
// Points first, then lines, then polygons (outline, then inside): the
// smallest target under the pointer wins.
const INTERACTIVE = [POINTS, LINE_HITS, OUTLINES, FILLS];
const FIT_PADDING = 36;
const FIT_MAX_ZOOM = 16;
const MAX_TOOLTIP_PROPERTIES = 6;
const POINT_FILTER = ['in', ['geometry-type'], ['literal', ['Point', 'MultiPoint']]];
const LINE_FILTER = ['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString']]];
const POLYGON_FILTER = ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]];
// Drawn bottom to top: fills, polygon outlines, lines, points.
const LAYER_FILTERS = {
  [FILLS]: POLYGON_FILTER,
  [OUTLINES]: POLYGON_FILTER,
  [LINES]: LINE_FILTER,
  [LINE_HITS]: LINE_FILTER,
  [POINTS]: POINT_FILTER,
};
const HOVER = ['boolean', ['feature-state', 'hover'], false];
// Points shrink as the map zooms out, so thousands stay apart at a
// regional view: this share of their radius at each zoom.
const POINT_SCALE = [[4, 0.4], [8, 0.6], [12, 1]];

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

// A layer's own geometry filter, with the legend entries the user hid.
function layerFilter(layer, hidden) {
  const own = LAYER_FILTERS[layer];
  return hidden.size ? ['all', own, ['!', ['in', ['get', 'legendKey'], ['literal', [...hidden]]]]] : own;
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

function scalar(value) {
  return value != null && value !== '' && typeof value !== 'object';
}

function propertiesOf(feature) {
  const properties = feature?.properties;
  return properties && typeof properties === 'object' && !Array.isArray(properties) ? properties : {};
}

// The rows a tooltip lists for a feature: a point's coordinates, then the
// coloured and sized properties, then the others.
function tooltipRows(feature, { geographic, colorBy, sizeBy, labelBy }) {
  const rows = [];
  if (feature.geometry?.type === 'Point') {
    const [x, y] = feature.geometry.coordinates;
    rows.push([geographic ? 'Longitude' : 'Easting', formatCoordinate(x, geographic)]);
    rows.push([geographic ? 'Latitude' : 'Northing', formatCoordinate(y, geographic)]);
  }
  const properties = propertiesOf(feature);
  const keys = [colorBy, sizeBy, ...Object.keys(properties)]
    .filter((key, index, all) => key && key !== labelBy && all.indexOf(key) === index)
    // Only the feature's own values: colorBy may name what it lacks.
    .filter((key) => Object.hasOwn(properties, key) && scalar(properties[key]));
  keys.slice(0, MAX_TOOLTIP_PROPERTIES).forEach((key) => rows.push([key, formatValue(properties[key])]));
  return rows;
}

// A point's drawn radius at a zoom, as the points layer scales it.
function radiusAt(radius, zoom) {
  if (zoom <= POINT_SCALE[0][0]) return radius * POINT_SCALE[0][1];
  for (let step = 1; step < POINT_SCALE.length; step += 1) {
    const [z1, s1] = POINT_SCALE[step];
    const [z0, s0] = POINT_SCALE[step - 1];
    if (zoom <= z1) return radius * (s0 + ((zoom - z0) / (z1 - z0)) * (s1 - s0));
  }
  return radius;
}

// Point names beside the points, on a canvas over the map, skipping any
// label that would overlap one already drawn.
function drawLabels(map, canvas, features, hidden, { ink, panel, font }) {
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
  context.font = `600 11px ${font}`;
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  context.lineWidth = 3;
  context.strokeStyle = panel;
  context.fillStyle = ink;
  const placed = [];
  // MapLibre draws a point on the world copy nearest the view's centre.
  const centre = map.getCenter?.()?.lng ?? 0;
  const zoom = map.getZoom?.() ?? POINT_SCALE.at(-1)[0];
  features.forEach((feature) => {
    const { label, legendKey, radius } = feature.properties;
    if (!label || hidden.has(legendKey)) return;
    const { type, coordinates } = feature.geometry;
    const positions = type === 'Point' ? [coordinates] : type === 'MultiPoint' ? coordinates : [];
    const labelWidth = context.measureText(label).width;
    // Each of a MultiPoint's positions is labelled where it is in view
    // and clear of other labels.
    positions.forEach(([longitude, latitude]) => {
      const point = map.project([longitude + 360 * Math.round((centre - longitude) / 360), latitude]);
      const left = point.x + radiusAt(radius, zoom) + 3;
      const box = { left, right: left + labelWidth, top: point.y - 7, bottom: point.y + 7 };
      if (box.right < 0 || box.left > width || box.bottom < 0 || box.top > height) return;
      if (placed.some((other) => box.left < other.right && box.right > other.left
        && box.top < other.bottom && box.bottom > other.top)) return;
      placed.push(box);
      context.strokeText(label, left, point.y);
      context.fillText(label, left, point.y);
    });
  });
}

// Point edges: the palette's edge colour, and its panel colour on hover.
function pointEdge({ panel, mapEdge }) {
  return ['case', HOVER, panel, mapEdge];
}

/**
 * Points, lines and polygons on a map, from a GeoJSON FeatureCollection,
 * coloured by a property, with points sized and labelled. Hovering a
 * feature shows its values; clicking it calls `onFeatureClick({ id, label,
 * properties, geometryType, longitude, latitude })`.
 *
 * `basemap` is 'satellite' (the default), 'none', a MapLibre style URL or
 * a style object. Tile credits sit behind a small i button. The app gives
 * the MapLibre module once with setBaselodeMapLibre.
 */
export function BaselodeMapToolUI({
  title,
  subtitle,
  data,
  crs,
  colorBy,
  colourMap,
  color,
  sizeBy,
  labelBy,
  labels,
  basemap,
  height = 360,
  onFeatureClick,
}) {
  const maplibregl = useMapLibre();
  const [rootRef, template, readPalette] = useToolUiTemplate(undefined);
  const theme = getToolUiThemeName(template);
  // The app's colours and font, read from the card (Baselode's until then).
  const palette = readPalette ?? getToolUiPalette(theme);
  const paletteRead = readPalette != null;
  const background = palette.panel;
  const { mapPoint, mapNoValue, mapEdge } = palette;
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
  // Credits start folded to their i button, so they cover nothing.
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [hidden, setHidden] = useState(() => new Set());
  const near = useNearViewport(viewportRef);

  const prepared = useMemo(
    () => prepareFeatureMap({
      data, crs, colorBy, colourMap, color, sizeBy, labelBy,
      defaultColour: mapPoint, noValueColour: mapNoValue,
    }),
    [data, crs, colorBy, colourMap, color, sizeBy, labelBy, mapPoint, mapNoValue],
  );
  // Labels by default for a few points, unless some share a position and
  // a label could name the wrong one.
  const showLabels = labels ?? ((prepared.points ?? 0) <= 30 && !prepared.coincident);
  // The theme's background is painted on the map in place, so a theme
  // change keeps the user's view.
  const backgroundRef = useRef(background);
  backgroundRef.current = background;
  const style = useMemo(() => mapStyle(basemap, backgroundRef.current), [basemap]);

  // Another basemap from the host replaces one that failed to load.
  useEffect(() => {
    if (failedStyleRef.current !== null && failedStyleRef.current !== style) {
      failedStyleRef.current = null;
      setFailure(null);
    }
  }, [style]);

  // A new legend starts with every entry shown; new colours for the same
  // entries (a theme change) keep what the user hid.
  const legendIdentity = JSON.stringify([
    prepared.legend?.title,
    (prepared.legend?.items || []).map((item) => [item.key, item.label]),
  ]);
  useEffect(() => setHidden(new Set()), [legendIdentity]);

  // Handlers read the latest props without re-creating the map.
  const latest = useRef({});
  latest.current = { prepared, hidden, showLabels, onFeatureClick, labelBy, palette };

  const redrawLabels = useCallback(() => {
    const map = mapRef.current;
    const canvas = labelCanvasRef.current;
    if (!map || !canvas) return;
    const { prepared: current, hidden: off, showLabels: on, palette: colours } = latest.current;
    if (!on || !current.features) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    drawLabels(map, canvas, current.features.features, off, colours);
  }, []);

  const fit = useCallback((animate) => {
    const map = mapRef.current;
    const bounds = latest.current.prepared.bounds;
    if (!map || !bounds) return;
    map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, animate });
    fittedRef.current = bounds;
  }, []);

  // Create the map once the card is near the viewport. Another basemap, or
  // trying again after a failure, makes a new map.
  useEffect(() => {
    // Made once the card's colours are read, so it opens in them.
    if (!near || !paletteRead || !maplibregl || failure || prepared.error || !containerRef.current) return undefined;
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

    // The features go on as soon as the style is ready, without waiting
    // for basemap tiles. Polygons under lines under points.
    map.on('style.load', () => {
      if (styleLoaded) return;
      styleLoaded = true;
      const { prepared: current } = latest.current;
      sentRef.current = current;
      map.addSource(SOURCE, { type: 'geojson', data: current.features });
      map.addLayer({
        id: FILLS,
        type: 'fill',
        source: SOURCE,
        filter: POLYGON_FILTER,
        paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': ['case', HOVER, 0.32, 0.18] },
      });
      // Polygon outlines on their own layer, so lines along a boundary
      // draw over it whatever the order of the features.
      const linePaint = { 'line-color': ['get', 'colour'], 'line-width': ['case', HOVER, 3, 2], 'line-opacity': 0.9 };
      map.addLayer({ id: OUTLINES, type: 'line', source: SOURCE, filter: POLYGON_FILTER, paint: linePaint });
      map.addLayer({ id: LINES, type: 'line', source: SOURCE, filter: LINE_FILTER, paint: linePaint });
      // Thin lines are hard to point at: a wider, invisible line takes the
      // pointer for them.
      map.addLayer({
        id: LINE_HITS,
        type: 'line',
        source: SOURCE,
        filter: LINE_FILTER,
        paint: { 'line-color': 'rgba(0,0,0,0)', 'line-width': 12, 'line-opacity': 0 },
      });
      map.addLayer({
        id: POINTS,
        type: 'circle',
        source: SOURCE,
        filter: POINT_FILTER,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'],
            ...POINT_SCALE.flatMap(([zoom, share]) => [zoom, ['*', ['get', 'radius'], share]])],
          'circle-color': ['get', 'colour'],
          'circle-stroke-color': pointEdge(latest.current.palette),
          // Zoom may only lead an expression, so hover is checked per stop.
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'],
            4, ['case', HOVER, 2, ['*', ['get', 'edge'], 0.5]],
            8, ['case', HOVER, 2, ['*', ['get', 'edge'], 1]],
            10, ['case', HOVER, 2, ['*', ['get', 'edge'], 1.5]]],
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

    // The feature under the pointer: points before lines before polygons.
    const pick = (point) => {
      const layers = INTERACTIVE.filter((layer) => map.getLayer(layer));
      if (!layers.length) return null;
      const hits = map.queryRenderedFeatures?.(point, { layers }) || [];
      const rank = (feature) => INTERACTIVE.indexOf(feature.layer?.id);
      // Hits on features drawn from older data (setData is asynchronous)
      // are ignored; the rest name a feature of the data sent.
      const sent = sentRef.current;
      const found = [...hits]
        .filter((hit) => sent && hit.properties?.rev === sent.revision)
        .sort((a, b) => rank(a) - rank(b))[0];
      if (!found) return null;
      const index = found.properties.index;
      const input = sent.inputs[index];
      return input ? { id: found.id, index, input } : null;
    };
    let hovered = null;
    const setHovered = (featureId) => {
      if (hovered != null) map.setFeatureState({ source: SOURCE, id: hovered }, { hover: false });
      hovered = featureId;
      if (hovered != null) map.setFeatureState({ source: SOURCE, id: hovered }, { hover: true });
    };
    const clearHover = () => {
      map.getCanvas().style.cursor = '';
      setHovered(null);
      setHover(null);
    };
    map.on('mousemove', (event) => {
      const found = pick(event.point);
      if (!found) {
        if (hovered != null) clearHover();
        return;
      }
      map.getCanvas().style.cursor = 'pointer';
      setHovered(found.id);
      setHover({ input: found.input, x: event.point.x, y: event.point.y });
    });
    map.on('mouseout', () => {
      map.getCanvas().style.cursor = '';
      clearHover();
    });
    // A tooltip stays where it was shown, so it goes when the view moves.
    map.on('movestart', clearHover);
    clearHoverRef.current = clearHover;
    map.on('click', (event) => {
      const found = pick(event.point);
      if (!found) {
        clearHover();
        return;
      }
      // A tap on a touch screen shows the tooltip, as hovering does.
      setHovered(found.id);
      setHover({ input: found.input, x: event.point.x, y: event.point.y });
      const { input } = found;
      latest.current.onFeatureClick?.({
        id: input.id ?? found.index,
        label: featureName(input, latest.current.labelBy),
        properties: propertiesOf(input),
        geometryType: input.geometry?.type,
        // A click on another world copy reads beyond ±180°.
        longitude: Number.isFinite(event.lngLat?.lng) ? wrapLongitude(event.lngLat.lng) : null,
        latitude: event.lngLat?.lat ?? null,
      });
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
    // changes go to its source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, paletteRead, maplibregl, style, failure, attempt, prepared.error, redrawLabels, fit]);

  // New features: replace the source's data, and fit the view when their
  // extent changed.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || prepared.error || sentRef.current === prepared) return;
    sentRef.current = prepared;
    map.getSource(SOURCE)?.setData(prepared.features);
    clearHoverRef.current();
    if (!sameBounds(prepared.bounds, fittedRef.current)) fit(false);
    redrawLabels();
  }, [ready, prepared, fit, redrawLabels]);

  useEffect(() => {
    const map = mapRef.current;
    if (ready && map?.getLayer?.('baselode-background')) {
      map.setPaintProperty('baselode-background', 'background-color', background);
    }
    if (ready && map?.getLayer?.(POINTS)) {
      map.setPaintProperty(POINTS, 'circle-stroke-color', pointEdge({ panel: background, mapEdge }));
    }
    redrawLabels();
  }, [ready, background, mapEdge, palette.ink, palette.font, redrawLabels]);

  // Legend toggles hide those features from every layer.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    Object.keys(LAYER_FILTERS).forEach((layer) => map.setFilter(layer, layerFilter(layer, hidden)));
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

  const hoveredFeature = hover ? hover.input : null;
  const hoveredLabel = hoveredFeature ? featureName(hoveredFeature, labelBy) : null;
  const hoveredRows = hoveredFeature
    ? tooltipRows(hoveredFeature, { geographic: prepared.geographic, colorBy, sizeBy, labelBy })
    : [];
  // Nothing to say about a feature without a name or values: no tooltip.
  const showTooltip = Boolean(hoveredLabel || hoveredRows.length);
  // The tooltip opens beside the pointer, on whichever side it fits, and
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
    || (maplibregl ? null : 'Maps need MapLibre: the app passes it to setBaselodeMapLibre (see the Baselode guide).');
  const skippedNote = !prepared.error && prepared.skipped
    ? `${prepared.skipped} ${prepared.skipped === 1 ? 'feature has' : 'features have'} no position on the map and ${prepared.skipped === 1 ? 'is' : 'are'} not shown.`
    : null;

  return (
    <section
      ref={rootRef}
      className="baselode-tool baselode-tool-map"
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
        className="baselode-tool-map__viewport"
        style={{ height }}
        aria-label={title ? `${title} map` : 'Map'}
        role="region"
      >
        {message ? (
          <div className="baselode-tool-map__message" role="status">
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
            <div ref={containerRef} className="baselode-tool-map__map" />
            <canvas ref={labelCanvasRef} className="baselode-tool-map__labels" aria-hidden="true" />
            <div className="baselode-tool-map__buttons">
              <button type="button" title="Show everything" aria-label="Show everything" onClick={() => fit(true)}>⤢</button>
            </div>
            {credits.length > 0 && (
              <div className={`baselode-tool-map__credits${creditsOpen ? ' is-open' : ''}`}>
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
            {showTooltip && (
              <div
                ref={tooltipRef}
                className="baselode-tool-map__tooltip"
                role="tooltip"
              >
                {hoveredLabel && <strong>{hoveredLabel}</strong>}
                <dl>
                  {hoveredRows.map(([key, value]) => (
                    <div key={key}><dt>{key}</dt><dd>{value}</dd></div>
                  ))}
                </dl>
              </div>
            )}
          </>
        )}
      </div>
      {skippedNote && <p className="baselode-tool-map__note">{skippedNote}</p>}
      {prepared.legend?.items.length > 0 && (
        <div className="baselode-tool-map__legend">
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
