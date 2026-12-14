/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// Both templates come from baselode_style.json, shared with the Python package.
import { describe, expect, it } from 'vitest';

import BASELODE_STYLE from '../src/data/baselode_style.json';
import { BASELODE_COLORWAY, BASELODE_LIGHT, BASELODE_TEMPLATE } from '../src/viz/baselodeTemplate.js';
import { BASELODE_DARK, BASELODE_DARK_TEMPLATE } from '../src/viz/baselodeDarkTemplate.js';

describe('shared chart style', () => {
  it('exports the palettes, colorway and templates from the shared file', () => {
    expect(BASELODE_LIGHT).toEqual(BASELODE_STYLE.palettes.light);
    expect(BASELODE_DARK).toEqual(BASELODE_STYLE.palettes.dark);
    expect(BASELODE_COLORWAY).toBe(BASELODE_TEMPLATE.layout.colorway);
    expect(BASELODE_COLORWAY).toHaveLength(10);
    expect(BASELODE_TEMPLATE).toEqual(BASELODE_STYLE.templates.baselode);
    expect(BASELODE_DARK_TEMPLATE).toEqual(BASELODE_STYLE.templates['baselode-dark']);
  });

  it('gives the dark template the light template typography and axis lines', () => {
    const light = BASELODE_TEMPLATE.layout;
    const dark = BASELODE_DARK_TEMPLATE.layout;
    expect(dark.font.family).toBe(light.font.family);
    expect(dark.font.size).toBe(light.font.size);
    expect(dark.title.x).toBe(light.title.x);
    expect(dark.title.font.size).toBe(light.title.font.size);
    expect(dark.hoverlabel.font.size).toBe(light.hoverlabel.font.size);
    expect(dark.legend.font.size).toBe(light.legend.font.size);
    for (const axis of ['xaxis', 'yaxis']) {
      expect(dark[axis].showline).toBe(true);
      expect(dark[axis].linecolor).toBe(BASELODE_DARK.line);
      expect(dark[axis].title.font.size).toBe(light[axis].title.font.size);
      expect(dark[axis].tickfont.size).toBe(light[axis].tickfont.size);
    }
  });

  it('gives ternary, polar and 3D plots dark backgrounds', () => {
    const dark = BASELODE_DARK_TEMPLATE.layout;
    expect(dark.ternary.bgcolor).toBe(BASELODE_DARK.bg);
    expect(dark.polar.bgcolor).toBe(BASELODE_DARK.bg);
    expect(dark.scene.xaxis.backgroundcolor).toBe(BASELODE_DARK.bg);
  });

  it('uses the plotly.js axis title form, not the Python-only title_font', () => {
    for (const template of [BASELODE_TEMPLATE, BASELODE_DARK_TEMPLATE]) {
      expect(template.layout.xaxis.title_font).toBeUndefined();
      expect(template.layout.xaxis.title.font.color).toBeDefined();
    }
  });
});
