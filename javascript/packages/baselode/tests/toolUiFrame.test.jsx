/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { readFileSync } from 'node:fs';
import { act, create as createTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('plotly.js-dist-min', () => ({
  default: { react: vi.fn(), newPlot: vi.fn(), purge: vi.fn(), Plots: { resize: vi.fn() } },
}));

// WebGL is unavailable here: a stand-in scene records its background.
const backgrounds = [];
vi.mock('../src/viz/baselode3dScene.js', () => ({
  default: class {
    constructor() {
      return new Proxy(this, {
        get: (target, key) => {
          if (key === 'setBackground') return (colour) => backgrounds.push(colour);
          return key in target ? target[key] : () => {};
        },
      });
    }
  },
}));

import { PlotlyChart } from '../src/tool-ui/PlotlyChart.jsx';
import { BaselodeScatterPlotToolUI } from '../src/tool-ui/BaselodeScatterPlotToolUI.jsx';
import { BaselodeTernaryPlotToolUI } from '../src/tool-ui/BaselodeTernaryPlotToolUI.jsx';
import { Baselode3DSceneToolUI } from '../src/tool-ui/Baselode3DSceneToolUI.jsx';
import {
  readDocumentColorScheme,
  schemeFromColorScheme,
} from '../src/tool-ui/hostTheme.js';
import { getToolUiThemeStyle, withFramePaper } from '../src/tool-ui/theme.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ROWS = [
  { au: 0.1, cu: 10, zn: 5, type: 'soil' },
  { au: 0.4, cu: 40, zn: 9, type: 'rock_chip' },
];

async function render(element) {
  let renderer;
  await act(async () => {
    renderer = createTestRenderer(element, { createNodeMock: () => ({ getContext: () => null }) });
  });
  return renderer;
}

function classList(element) {
  return {
    contains: (name) => element.classes.includes(name),
  };
}

/** A minimal page: <html> and <body> with classes, and a computed color-scheme. */
function stubPage({ html = [], body = [], colorScheme = 'normal', prefersDark = false } = {}) {
  const documentElement = { classes: html };
  const bodyElement = { classes: body };
  documentElement.classList = classList(documentElement);
  bodyElement.classList = classList(bodyElement);
  vi.stubGlobal('document', { documentElement, body: bodyElement });
  vi.stubGlobal('getComputedStyle', () => ({ colorScheme }));
  vi.stubGlobal('window', { matchMedia: () => ({ matches: prefersDark, addEventListener() {}, removeEventListener() {} }) });
}

afterEach(() => {
  vi.unstubAllGlobals();
  backgrounds.length = 0;
});

describe('Tool UI palette stylesheet', () => {
  const css = readFileSync(new URL('../src/tool-ui/style.css', import.meta.url), 'utf8');

  function block(selector) {
    const start = css.indexOf(`${selector} {`);
    expect(start).toBeGreaterThanOrEqual(0);
    const body = css.slice(start, css.indexOf('}', start));
    return Object.fromEntries(
      [...body.matchAll(/(--baselode-tool-[a-z0-9-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]),
    );
  }

  it('carries the light palette of baselode_style.json', () => {
    expect(block(':where(.baselode-tool)')).toMatchObject(getToolUiThemeStyle('baselode'));
  });

  it('carries the dark palette of baselode_style.json', () => {
    expect(block(":where(.baselode-tool[data-baselode-theme='baselode-dark'])"))
      .toMatchObject(getToolUiThemeStyle('baselode-dark'));
  });
});

describe('host colour scheme', () => {
  it('reads color-scheme values', () => {
    expect(schemeFromColorScheme('dark')).toBe('dark');
    expect(schemeFromColorScheme('light')).toBe('light');
    expect(schemeFromColorScheme('normal')).toBe('light');
    expect(schemeFromColorScheme('')).toBe('light');
  });

  it('follows the operating system when the page supports both', () => {
    stubPage({ prefersDark: true });
    expect(schemeFromColorScheme('light dark')).toBe('dark');
    stubPage({ prefersDark: false });
    expect(schemeFromColorScheme('light dark')).toBe('light');
  });

  it('is light without a document', () => {
    expect(readDocumentColorScheme()).toBe('light');
  });

  it('prefers a dark or light class on <body>, then <html>, then color-scheme', () => {
    stubPage({ html: ['dark'] });
    expect(readDocumentColorScheme()).toBe('dark');
    stubPage({ html: ['dark'], body: ['light'] });
    expect(readDocumentColorScheme()).toBe('light');
    stubPage({ colorScheme: 'dark' });
    expect(readDocumentColorScheme()).toBe('dark');
    stubPage();
    expect(readDocumentColorScheme()).toBe('light');
  });
});

describe('withFramePaper', () => {
  it('makes Baselode charts transparent so the card shows through', () => {
    const layout = withFramePaper({ ternary: { sum: 100 }, title: { text: 'x' } }, 'baselode-dark');
    expect(layout.paper_bgcolor).toBe('rgba(0,0,0,0)');
    expect(layout.plot_bgcolor).toBe('rgba(0,0,0,0)');
    expect(layout.ternary).toEqual({ sum: 100, bgcolor: 'rgba(0,0,0,0)' });
    expect(layout.title).toEqual({ text: 'x' });
  });

  it('keeps the plotly-default plot area', () => {
    const layout = withFramePaper({}, 'plotly-default');
    expect(layout.paper_bgcolor).toBe('rgba(0,0,0,0)');
    expect(layout.plot_bgcolor).toBeUndefined();
    expect(layout.ternary).toBeUndefined();
  });
});

describe('analytics plot frame', () => {
  it('renders a themed card with the title in its header', async () => {
    const renderer = await render(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" title="Au vs Cu" />,
    );
    const card = renderer.root.findByType('article');
    expect(card.props.className).toBe('baselode-tool baselode-tool-plot baselode-tool-plot--scatter');
    expect(card.props['data-baselode-theme']).toBe('baselode');
    expect(renderer.root.findByType('h3').children).toEqual(['Au vs Cu']);
    const chart = renderer.root.findByType(PlotlyChart);
    // The title is in the header, not drawn again by Plotly.
    expect(chart.props.layout.title.text).toBe('');
    expect(chart.props.layout.paper_bgcolor).toBe('rgba(0,0,0,0)');
  });

  it('has no header without a title', async () => {
    const renderer = await render(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" />);
    expect(renderer.root.findAllByType('header')).toHaveLength(0);
  });

  it('follows a dark host page when no template is given', async () => {
    stubPage({ html: ['dark'] });
    const renderer = await render(
      <BaselodeTernaryPlotToolUI rows={ROWS} aProp="au" bProp="cu" cProp="zn" />,
    );
    expect(renderer.root.findByType('article').props['data-baselode-theme']).toBe('baselode-dark');
    const { layout } = renderer.root.findByType(PlotlyChart).props;
    expect(layout.template.layout.paper_bgcolor).toBe('#1b1b1f');
  });

  it('keeps an explicit template whatever the host', async () => {
    stubPage({ html: ['dark'] });
    const renderer = await render(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" template="baselode" />,
    );
    expect(renderer.root.findByType('article').props['data-baselode-theme']).toBe('baselode');
  });
});

describe('3D scene background', () => {
  it('follows a dark host page when no background is given', async () => {
    stubPage({ html: ['dark'] });
    const renderer = await render(<Baselode3DSceneToolUI id="scene" />);
    expect(renderer.root.findByType('article').props['data-baselode-theme']).toBe('baselode-dark');
    expect(backgrounds.at(-1)).toBe('black');
  });

  it('keeps an explicit background', async () => {
    stubPage({ html: ['dark'] });
    await render(<Baselode3DSceneToolUI id="scene" background="white" />);
    expect(backgrounds.at(-1)).toBe('white');
  });
});
