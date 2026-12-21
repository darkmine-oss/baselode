/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { BASELODE_LIGHT, BASELODE_TEMPLATE } from '../viz/baselodeTemplate.js';
import { BASELODE_DARK, BASELODE_DARK_TEMPLATE } from '../viz/baselodeDarkTemplate.js';
import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { useHostColorScheme } from './hostTheme.js';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

// Map defaults, the same in both themes (style.css carries them too).
const MAP_POINT = '#b4c49c';
const MAP_EDGE = '#1a1714';
const MAP_NO_VALUE = '#94a3b8';
const DEFAULT_FONT = BASELODE_TEMPLATE.layout.font.family;

// Palette keys and the style.css variable each is read from (`--_bt-<name>`,
// resolved from the app's `--baselode-tool-<name>`).
const PALETTE_VARIABLES = {
  bg: 'bg',
  panel: 'panel',
  ink: 'ink',
  inkSoft: 'ink-soft',
  grid: 'grid',
  line: 'line',
  accent: 'accent',
  muted1: 'muted-1',
  muted2: 'muted-2',
  muted3: 'muted-3',
  primary: 'primary',
  mapPoint: 'map-point',
  mapEdge: 'map-edge',
  mapNoValue: 'map-no-value',
};

function toToolUiThemeVars(palette) {
  return {
    '--baselode-tool-bg': palette.bg,
    '--baselode-tool-panel': palette.panel,
    '--baselode-tool-ink': palette.ink,
    '--baselode-tool-ink-soft': palette.ink_soft,
    '--baselode-tool-grid': palette.grid,
    '--baselode-tool-line': palette.line,
    '--baselode-tool-accent': palette.accent,
    '--baselode-tool-muted-1': palette.muted_1,
    '--baselode-tool-muted-2': palette.muted_2,
    '--baselode-tool-muted-3': palette.muted_3,
    '--baselode-tool-primary': palette.primary || palette.accent,
  };
}

export function getToolUiThemeName(theme) {
  return theme === 'baselode-dark' || theme === 'black' ? 'baselode-dark' : 'baselode';
}

/**
 * The `--baselode-tool-*` palette variables of a theme. style.css carries the
 * same values for `data-baselode-theme` (checked by toolUiTheme.test.js), so
 * an app can override them with ordinary CSS.
 */
export function getToolUiThemeStyle(theme) {
  return toToolUiThemeVars(
    getToolUiThemeName(theme) === 'baselode-dark' ? BASELODE_DARK : BASELODE_LIGHT
  );
}

/**
 * Baselode's own palette for a theme, as `readToolUiPalette` returns it:
 * what a widget uses when it cannot read its element's styles.
 */
export function getToolUiPalette(theme) {
  const dark = getToolUiThemeName(theme) === 'baselode-dark';
  const palette = dark ? BASELODE_DARK : BASELODE_LIGHT;
  return {
    bg: palette.bg,
    panel: palette.panel,
    ink: palette.ink,
    inkSoft: palette.ink_soft,
    grid: palette.grid,
    line: palette.line,
    accent: palette.accent,
    muted1: palette.muted_1,
    muted2: palette.muted_2,
    muted3: palette.muted_3,
    primary: palette.primary || palette.accent,
    mapPoint: MAP_POINT,
    mapEdge: MAP_EDGE,
    mapNoValue: MAP_NO_VALUE,
    font: DEFAULT_FONT,
  };
}

// Colours both Plotly and MapLibre read: hex, and rgb()/rgba() with commas.
const PLAIN_COLOUR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*){2,3}\))$/i;
let pixel;

// *colour* as rgba() from a canvas pixel, for computed colours outside sRGB
// syntax (oklch(), color(srgb ...)); null without a canvas.
function canvasColour(colour) {
  if (pixel === undefined) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      pixel = canvas.getContext('2d', { willReadFrequently: true });
    } catch {
      pixel = null;
    }
  }
  if (!pixel) return null;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = colour;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${Number((a / 255).toFixed(3))})`;
}

// Turns CSS colours into explicit sRGB for Plotly and MapLibre: each is set
// as the colour of a probe inside the widget, so currentColor, named and
// modern colours resolve as the card shows them.
function colourReader(element) {
  let probe = null;
  const read = (value, fallback) => {
    if (PLAIN_COLOUR.test(value)) return value;
    try {
      if (!probe) {
        probe = element.ownerDocument.createElement('span');
        probe.style.display = 'none';
        element.appendChild(probe);
      }
      probe.style.color = '';
      probe.style.color = value;
      if (!probe.style.color) return fallback;
      const computed = getComputedStyle(probe).color;
      if (PLAIN_COLOUR.test(computed)) return computed;
      return (computed && canvasColour(computed)) || fallback;
    } catch {
      return fallback;
    }
  };
  read.done = () => probe?.remove();
  return read;
}

/**
 * The palette and font a widget draws with, read from its root *element*:
 * the app's `--baselode-tool-*` values wherever the app set them, else
 * Baselode's for *template*, and the element's font. Without an element or
 * computed styles (server rendering, tests) it is `getToolUiPalette`.
 *
 * Returns
 * -------
 * object
 *     { bg, panel, ink, inkSoft, grid, line, accent, muted1, muted2, muted3,
 *       primary, mapPoint, mapEdge, mapNoValue, font }: CSS colours and a
 *     font-family list.
 */
export function readToolUiPalette(element, template) {
  const fallback = getToolUiPalette(template);
  if (!element || typeof getComputedStyle !== 'function') return fallback;
  let style;
  try {
    style = getComputedStyle(element);
  } catch {
    return fallback;
  }
  if (typeof style?.getPropertyValue !== 'function') return fallback;
  const palette = { ...fallback };
  const colour = colourReader(element);
  Object.entries(PALETTE_VARIABLES).forEach(([key, name]) => {
    const value = style.getPropertyValue(`--_bt-${name}`)?.trim();
    if (value) palette[key] = colour(value, fallback[key]);
  });
  colour.done();
  const font = style.fontFamily?.trim();
  if (font) palette.font = font;
  return palette;
}

function samePalette(a, b) {
  return Boolean(a && b) && Object.keys(b).every((key) => a[key] === b[key]);
}

// The palette read from *rootRef* after mount, and again whenever
// *template* or the host's colour scheme changes; null before mount.
function usePaletteOf(rootRef, template, scheme) {
  const [palette, setPalette] = useState(null);
  useIsomorphicLayoutEffect(() => {
    const next = readToolUiPalette(rootRef.current, template);
    setPalette((current) => (samePalette(current, next) ? current : next));
  }, [rootRef, template, scheme]);
  return palette;
}

/**
 * The palette and font of the Tool UI whose root element is *rootRef*'s
 * (see `readToolUiPalette`), kept up to date with the host's colour
 * scheme. Null until the element has mounted.
 */
export function useToolUiPalette(rootRef, template) {
  return usePaletteOf(rootRef, template, useHostColorScheme(rootRef));
}

/**
 * Plotly template for a Tool UI `template` prop: the dark template for
 * 'baselode-dark', none (Plotly's own) for 'plotly-default', otherwise the
 * light Baselode template.
 */
export function resolvePlotTemplate(template) {
  if (template === 'baselode-dark') return BASELODE_DARK_TEMPLATE;
  if (template === 'plotly-default') return null;
  return BASELODE_TEMPLATE;
}

/**
 * The default colour of ungrouped analytics traces for *template*: the dark
 * palette's soft ink on 'baselode-dark', where the builders' slate default
 * barely shows; undefined (the builder's default) otherwise.
 */
export function defaultMarkerColour(template, palette) {
  if (template === 'plotly-default') return undefined;
  return (palette || getToolUiPalette(template)).inkSoft;
}

/**
 * The Plotly template a Tool UI chart draws with: `resolvePlotTemplate`'s,
 * in the colours and font of *palette* (from `useToolUiTemplate`), so the
 * chart takes the app's styling. None for 'plotly-default'.
 */
export function toolUiPlotTemplate(template, palette) {
  const base = resolvePlotTemplate(template);
  if (!base || !palette) return base;
  const { bg, ink, inkSoft, grid, line, muted3, font } = palette;
  const layout = base.layout;
  const axis = (own) => ({
    ...own,
    gridcolor: grid,
    linecolor: line,
    tickcolor: line,
    zerolinecolor: line,
    tickfont: { ...own?.tickfont, color: inkSoft, family: font },
    title: { ...own?.title, font: { ...own?.title?.font, color: ink, family: font } },
  });
  // Ternary and polar axes keep the stronger outline Plotly gives them.
  const outlined = (own) => ({ ...axis(own), linecolor: ink });
  return {
    ...base,
    layout: {
      ...layout,
      paper_bgcolor: bg,
      plot_bgcolor: bg,
      font: { ...layout.font, color: ink, family: font },
      title: { ...layout.title, font: { ...layout.title?.font, color: ink, family: font } },
      hoverlabel: {
        ...layout.hoverlabel,
        bgcolor: bg,
        bordercolor: line,
        font: { ...layout.hoverlabel?.font, color: ink, family: font },
      },
      legend: {
        ...layout.legend,
        bgcolor: 'rgba(0,0,0,0)',
        bordercolor: muted3,
        font: { ...layout.legend?.font, color: ink, family: font },
      },
      xaxis: axis(layout.xaxis),
      yaxis: axis(layout.yaxis),
      ternary: {
        ...layout.ternary,
        bgcolor: bg,
        aaxis: outlined(layout.ternary?.aaxis),
        baxis: outlined(layout.ternary?.baxis),
        caxis: outlined(layout.ternary?.caxis),
      },
      ...(layout.polar ? {
        polar: {
          ...layout.polar,
          bgcolor: bg,
          radialaxis: outlined(layout.polar.radialaxis),
          angularaxis: outlined(layout.polar.angularaxis),
        },
      } : {}),
    },
  };
}

/**
 * Class names for the element a Plotly chart draws into inside a Tool UI
 * card. style.css makes the chart's paper transparent on screen, so the card
 * (or glass) shows through, and the plot area too for Baselode templates,
 * which paint it in the paper colour; 'plotly-default' keeps its own plot
 * area. The figure itself keeps its backgrounds, so images downloaded from
 * the mode bar stay opaque.
 */
export function toolUiChartClassName(template) {
  return template === 'plotly-default'
    ? 'baselode-tool__chart baselode-tool__chart--own-plot-area'
    : 'baselode-tool__chart';
}

/**
 * The chart template a Tool UI uses, a ref for its root element, and the
 * palette read from that element. An explicit *template* wins; without one
 * the Tool UI follows the host page: 'baselode-dark' in a dark page, else
 * 'baselode'. The palette (see `readToolUiPalette`) is null until the root
 * has mounted, and is read again when the template or the host's colour
 * scheme changes, so it follows an app that restyles by scheme.
 *
 * Returns
 * -------
 * [ref, template, palette]
 */
export function useToolUiTemplate(template) {
  const rootRef = useRef(null);
  const scheme = useHostColorScheme(rootRef);
  const resolved = template ?? (scheme === 'dark' ? 'baselode-dark' : 'baselode');
  const palette = usePaletteOf(rootRef, resolved, scheme);
  return [rootRef, resolved, palette];
}

/**
 * The 3D scene background, and a ref for the scene's root element. An
 * explicit *background* wins; without one the scene follows the host page:
 * 'black' in a dark page, else 'white'.
 *
 * Returns
 * -------
 * [ref, background]
 */
export function useToolUiSceneBackground(background) {
  const rootRef = useRef(null);
  const scheme = useHostColorScheme(rootRef, background == null);
  if (background != null) return [rootRef, background];
  return [rootRef, scheme === 'dark' ? 'black' : 'white'];
}
