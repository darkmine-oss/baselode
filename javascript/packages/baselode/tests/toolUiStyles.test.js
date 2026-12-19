/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Tool UI stylesheet', () => {
  it('carries every geophysics raster viewer rule for package consumers', () => {
    const toolUi = read('../src/tool-ui/style.css');
    const rules = read('../src/viz/GeophysicsRasterViewer.css')
      .split('\n')
      .filter((line) => line.startsWith('.'));
    expect(rules.length).toBeGreaterThan(5);
    for (const rule of rules) expect(toolUi).toContain(rule);
  });

  it('keeps strip-log track contents inside the track when it narrows', () => {
    const css = read('../src/tool-ui/style.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (selector) => {
      const at = css.indexOf(`${selector} {`);
      expect(at).toBeGreaterThan(-1);
      return css.slice(at, css.indexOf('}', at));
    };
    const subgrid = css.slice(css.indexOf('@supports (grid-template-rows: subgrid)'));
    const track = subgrid.slice(subgrid.indexOf('.baselode-tool-strip-log__track {'));
    // An auto column grows to fit a chart drawn at an earlier, wider size.
    expect(track.slice(0, track.indexOf('}'))).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(subgrid).toMatch(/\.baselode-tool-strip-log__track > \* \{\s*min-width: 0;/);
    expect(rule('.baselode-tool-strip-log__controls')).toMatch(/flex-wrap:\s*wrap/);
  });

  it('lets a long legend name wrap inside its track', () => {
    const css = read('../src/tool-ui/style.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const at = css.indexOf('.baselode-tool-strip-log__chip {');
    const chip = css.slice(at, css.indexOf('}', at));
    expect(chip).not.toMatch(/white-space:\s*nowrap/);
    expect(chip).toMatch(/overflow-wrap:\s*anywhere/);
    expect(chip).toMatch(/max-width:\s*100%/);
    const titleAt = css.indexOf('.baselode-tool-strip-log__chips-title,');
    const title = css.slice(titleAt, css.indexOf('}', titleAt));
    expect(title).toMatch(/overflow-wrap:\s*anywhere/);
    expect(title).toMatch(/min-width:\s*0/);
  });
});
