/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Baselode Light Plotly template.
 *
 * Defines the Baselode visual identity for Plotly charts. Apply this template
 * by including it in the layout object passed to Plotly:
 *
 * ```js
 * import { BASELODE_TEMPLATE } from 'baselode';
 * Plotly.react(el, data, { ...layout, template: BASELODE_TEMPLATE });
 * ```
 *
 * Baselode plotting helpers apply this template by default. Pass a different
 * template as an option to override the visual style.
 *
 * The palettes and both templates come from `baselode_style.json`,
 * a copy of the Python package's canonical file, so the two packages draw
 * the same charts.
 */
import BASELODE_STYLE from '../data/baselode_style.json' with { type: 'json' };

/** @type {string} Name of the Baselode Plotly template. */
export const BASELODE_TEMPLATE_NAME = 'baselode';

/** @type {string} Alias for the Baselode Light template name. */
export const BASELODE_LIGHT_TEMPLATE_NAME = BASELODE_TEMPLATE_NAME;

/**
 * Default colorway used across Baselode charts. The same array as the light
 * template's `layout.colorway`, so changing one changes both.
 *
 * @type {string[]}
 */
export const BASELODE_COLORWAY = BASELODE_STYLE.templates[BASELODE_TEMPLATE_NAME].layout.colorway;

/** @type {Object} Baselode Light colour palette. */
export const BASELODE_LIGHT = BASELODE_STYLE.palettes.light;

/**
 * Baselode Plotly template object.
 *
 * This object can be passed directly as the ``template`` property of a Plotly
 * layout to apply Baselode's default visual style. Baselode plotting helpers
 * include this template in their returned layout objects automatically.
 *
 * @type {Object}
 */
export const BASELODE_TEMPLATE = BASELODE_STYLE.templates[BASELODE_TEMPLATE_NAME];

/** @type {Object} Alias for {@link BASELODE_TEMPLATE} — the Baselode Light theme. */
export const BASELODE_LIGHT_TEMPLATE = BASELODE_TEMPLATE;
