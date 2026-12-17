/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { BASELODE_LIGHT, BASELODE_TEMPLATE } from '../viz/baselodeTemplate.js';
import { BASELODE_DARK, BASELODE_DARK_TEMPLATE } from '../viz/baselodeDarkTemplate.js';
import { useRef } from 'react';
import { useHostColorScheme } from './hostTheme.js';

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
 * Plotly template for a Tool UI `template` prop: the dark template for
 * 'baselode-dark', none (Plotly's own) for 'plotly-default', otherwise the
 * light Baselode template.
 */
export function resolvePlotTemplate(template) {
  if (template === 'baselode-dark') return BASELODE_DARK_TEMPLATE;
  if (template === 'plotly-default') return null;
  return BASELODE_TEMPLATE;
}

const TRANSPARENT = 'rgba(0,0,0,0)';

/**
 * *layout* with a transparent paper, so the Tool UI frame behind the chart
 * shows through (the frame paints the palette background, or glass). Baselode
 * templates also get a transparent plot area and ternary background: they
 * paint those in the paper colour anyway. 'plotly-default' keeps its own.
 */
export function withFramePaper(layout, template) {
  const next = { ...layout, paper_bgcolor: TRANSPARENT };
  if (template === 'plotly-default') return next;
  next.plot_bgcolor = TRANSPARENT;
  next.ternary = { ...(layout?.ternary || {}), bgcolor: TRANSPARENT };
  return next;
}

/**
 * The chart template a Tool UI uses, and a ref for its root element. An
 * explicit *template* wins; without one the Tool UI follows the host page:
 * 'baselode-dark' in a dark page, else 'baselode'.
 *
 * Returns
 * -------
 * [ref, template]
 */
export function useToolUiTemplate(template) {
  const rootRef = useRef(null);
  const scheme = useHostColorScheme(rootRef, template == null);
  if (template != null) return [rootRef, template];
  return [rootRef, scheme === 'dark' ? 'baselode-dark' : 'baselode'];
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
