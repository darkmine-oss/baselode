/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Baselode Dark Plotly template.
 *
 * Applies the Baselode Dark visual identity: dark warm backgrounds, Inter
 * typography, subtle warm grid lines, and light ink primary colours accented
 * with the signature highlight yellow.
 *
 * ```js
 * import { BASELODE_DARK_TEMPLATE } from 'baselode';
 * Plotly.react(el, data, { ...layout, template: BASELODE_DARK_TEMPLATE });
 * ```
 *
 * Defined in `baselode_style.json`, shared with the Python package.
 */
import BASELODE_STYLE from '../data/baselode_style.json' with { type: 'json' };

/** @type {Object} Baselode Dark colour palette. */
export const BASELODE_DARK = BASELODE_STYLE.palettes.dark;

/** @type {string} Name key for the Baselode Dark template. */
export const BASELODE_DARK_TEMPLATE_NAME = 'baselode-dark';

/**
 * Baselode Dark Plotly template object.
 *
 * Pass directly as the ``template`` property of a Plotly layout to apply
 * the Baselode Dark visual style.
 *
 * @type {Object}
 */
export const BASELODE_DARK_TEMPLATE = BASELODE_STYLE.templates[BASELODE_DARK_TEMPLATE_NAME];
