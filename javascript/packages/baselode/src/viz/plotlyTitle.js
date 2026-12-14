/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * A Plotly title as a title object.
 *
 * plotly.js 3 ignores titles given as plain strings (layout, axis and
 * legend titles); plotly.js 2 accepts both forms. Strings become
 * `{ text }`, title objects pass through, and an empty title is left out.
 *
 * @param {string|Object|null|undefined} title
 * @returns {Object|undefined}
 */
export function plotlyTitle(title) {
  if (title == null || title === '') return undefined;
  return typeof title === 'string' ? { text: title } : title;
}
