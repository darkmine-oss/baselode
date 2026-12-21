/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { readFileSync } from 'node:fs';
import { act, create as createTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('plotly.js-dist-min', () => ({
  default: {
    react: vi.fn(),
    newPlot: vi.fn(),
    purge: vi.fn(),
    downloadImage: vi.fn(),
    Icons: { camera: { name: 'camera' } },
    Plots: { resize: vi.fn() },
  },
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

import Plotly from 'plotly.js-dist-min';
import { PlotlyChart } from '../src/tool-ui/PlotlyChart.jsx';
import { withExportTitle } from '../src/tool-ui/ToolUiPlotFrame.jsx';
import { BaselodeScatterPlotToolUI } from '../src/tool-ui/BaselodeScatterPlotToolUI.jsx';
import { BaselodeTernaryPlotToolUI } from '../src/tool-ui/BaselodeTernaryPlotToolUI.jsx';
import { Baselode3DSceneToolUI } from '../src/tool-ui/Baselode3DSceneToolUI.jsx';
import { BaselodeAssistantToolState } from '../src/assistant-ui/index.jsx';
import {
  BaselodeToolUiThemeProvider,
  normalizeToolUiHostTheme,
  readDocumentColorScheme,
  schemeFromColorScheme,
} from '../src/tool-ui/hostTheme.js';
import { getToolUiThemeStyle, toolUiChartClassName } from '../src/tool-ui/theme.js';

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

  // Each private `--_bt-x: var(--baselode-tool-x, fallback)` as
  // { '--baselode-tool-x': fallback }.
  function fallbacks(selector) {
    const start = css.indexOf(`${selector} {`);
    expect(start).toBeGreaterThanOrEqual(0);
    const body = css.slice(start, css.indexOf('}', start));
    return Object.fromEntries(
      [...body.matchAll(/--_bt-([a-z0-9-]+):\s*var\((--baselode-tool-\1),\s*([^;]+)\);/g)]
        .map((match) => [match[2], match[3].trim()]),
    );
  }

  it('falls back to the light palette of baselode_style.json', () => {
    expect(fallbacks(':where(.baselode-tool, .baselode-assistant-tool-state, .baselode-tool-ui-loading)'))
      .toMatchObject(getToolUiThemeStyle('baselode'));
  });

  it('falls back to the dark palette of baselode_style.json', () => {
    expect(fallbacks(":where(.baselode-tool, .baselode-assistant-tool-state)[data-baselode-theme='baselode-dark']"))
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

describe('toolUiChartClassName', () => {
  it('lets the card show through Baselode charts on screen', () => {
    expect(toolUiChartClassName('baselode')).toBe('baselode-tool__chart');
    expect(toolUiChartClassName('baselode-dark')).toBe('baselode-tool__chart');
  });

  it('keeps the plotly-default plot area', () => {
    expect(toolUiChartClassName('plotly-default')).toBe('baselode-tool__chart baselode-tool__chart--own-plot-area');
  });
});

// The card's computed style when an app sets --baselode-tool-* on an
// ancestor: style.css resolves them into the card's --_bt-* values.
function stubAppStyle(values, fontFamily) {
  vi.stubGlobal('getComputedStyle', () => ({
    colorScheme: 'normal',
    fontFamily,
    getPropertyValue: (name) => values[name] ?? '',
  }));
}

describe('app styling', () => {
  it('draws a chart in the colours and font the app set', async () => {
    stubAppStyle({ '--_bt-ink': '#ede6da', '--_bt-bg': '#3e3836', '--_bt-ink-soft': 'rgb(201, 191, 176)' }, 'Georgia, serif');
    const renderer = await render(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" />);
    const { layout, data } = renderer.root.findByType(PlotlyChart).props;
    expect(layout.template.layout.font).toMatchObject({ color: '#ede6da', family: 'Georgia, serif' });
    expect(layout.template.layout.paper_bgcolor).toBe('#3e3836');
    expect(data[0].marker.color).toBe('rgb(201, 191, 176)');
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
    // The figure keeps the template's paper, so downloaded images stay
    // opaque; only the stylesheet hides it on screen.
    expect(chart.props.layout.paper_bgcolor).toBeUndefined();
    expect(renderer.root.findByProps({ className: 'baselode-tool-plot__chart baselode-tool__chart' })).toBeTruthy();
  });

  it('downloads images with the title the header shows', async () => {
    const renderer = await render(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" title="Au vs Cu" showModeBar />,
    );
    const { config } = renderer.root.findByType(PlotlyChart).props;
    expect(config.modeBarButtonsToRemove).toEqual(['toImage']);
    const [button] = config.modeBarButtonsToAdd;
    const graph = { data: [{ x: [1] }], layout: { margin: { t: 20 } }, _fullLayout: { width: 640, height: 480 } };
    await act(async () => { await button.click(graph); });
    expect(Plotly.downloadImage).toHaveBeenCalledWith(
      { data: graph.data, layout: { title: { text: 'Au vs Cu' }, margin: { t: 50 } } },
      { format: 'png', filename: 'newplot', width: 640, height: 480 },
    );
  });

  it('downloads the current title after the title changes', async () => {
    const renderer = await render(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" title="First" showModeBar />,
    );
    // Plotly 2 keeps the first button (same name) across Plotly.react.
    const [firstButton] = renderer.root.findByType(PlotlyChart).props.config.modeBarButtonsToAdd;
    await act(async () => {
      renderer.update(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" title="Second" showModeBar />);
    });
    Plotly.downloadImage.mockClear();
    await act(async () => { await firstButton.click({ data: [], layout: {}, _fullLayout: {} }); });
    expect(Plotly.downloadImage.mock.calls[0][0].layout.title.text).toBe('Second');
  });

  it('tells the user when a download fails, and clears it after one works', async () => {
    const renderer = await render(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" title="Au vs Cu" showModeBar />,
    );
    const [button] = renderer.root.findByType(PlotlyChart).props.config.modeBarButtonsToAdd;
    const graph = { data: [], layout: {}, _fullLayout: {} };
    Plotly.downloadImage.mockRejectedValueOnce(new Error('canvas tainted'));
    await act(async () => { await button.click(graph); });
    const notice = renderer.root.findByProps({ role: 'alert' });
    expect(notice.children.join('')).toBe('The image could not be downloaded: canvas tainted');
    Plotly.downloadImage.mockResolvedValueOnce('ok');
    await act(async () => { await button.click(graph); });
    expect(renderer.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  });

  it("keeps Plotly's own download without a title or mode bar", async () => {
    const untitled = await render(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" showModeBar />);
    expect(untitled.root.findByType(PlotlyChart).props.config).toBeUndefined();
    const hidden = await render(<BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" title="T" />);
    expect(hidden.root.findByType(PlotlyChart).props.config).toBeUndefined();
  });

  it('widens the top margin for an exported title', () => {
    expect(withExportTitle({ margin: { l: 60, t: 50 }, title: { x: 0.05 } }, 'T'))
      .toEqual({ margin: { l: 60, t: 80 }, title: { x: 0.05, text: 'T' } });
    expect(withExportTitle({}, 'T')).toEqual({ margin: { t: 50 }, title: { text: 'T' } });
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
    const { layout, data } = renderer.root.findByType(PlotlyChart).props;
    expect(layout.template.layout.paper_bgcolor).toBe('#1b1b1f');
    // Ungrouped points take the dark palette's soft ink, not the light slate.
    expect(data[0].marker.color).toBe('#c8c8b8');
  });

  it('keeps a caller marker colour on a dark host', async () => {
    stubPage({ html: ['dark'] });
    const renderer = await render(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" markerColor="#ff8800" />,
    );
    expect(renderer.root.findByType(PlotlyChart).props.data[0].marker.color).toBe('#ff8800');
  });

  it('keeps an explicit template whatever the host', async () => {
    stubPage({ html: ['dark'] });
    const renderer = await render(
      <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" template="baselode" />,
    );
    expect(renderer.root.findByType('article').props['data-baselode-theme']).toBe('baselode');
  });
});

describe('assistant state cards', () => {
  it('take the host theme, like the Tool UI cards', async () => {
    stubPage({ html: ['dark'] });
    const dark = await render(<BaselodeAssistantToolState state="running" />);
    expect(dark.root.findByType('section').props['data-baselode-theme']).toBe('baselode-dark');
    stubPage();
    const light = await render(<BaselodeAssistantToolState state="error" />);
    expect(light.root.findByType('section').props['data-baselode-theme']).toBe('baselode');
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

describe('scoped theme containers', () => {
  /** A fake element chain: classes, parentElement and closest('.dark, .light'). */
  function fakeElement(classes, parentElement = null) {
    const element = { classes, parentElement };
    element.classList = classList(element);
    element.closest = () => {
      for (let node = element; node; node = node.parentElement) {
        if (node.classes.includes('dark') || node.classes.includes('light')) return node;
      }
      return null;
    };
    return element;
  }

  it('re-themes when a container switches between light and dark', async () => {
    const observers = [];
    vi.stubGlobal('MutationObserver', class {
      constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
      observe(target) { this.targets.push(target); }
      disconnect() { this.targets = []; }
    });
    stubPage();
    const container = fakeElement(['light'], document.body);
    const root = fakeElement([], container);
    // The layout effect is only wired up when a document exists at import.
    vi.resetModules();
    const { BaselodeScatterPlotToolUI: Scatter } = await import('../src/tool-ui/BaselodeScatterPlotToolUI.jsx');
    let renderer;
    await act(async () => {
      renderer = createTestRenderer(<Scatter rows={ROWS} xProp="au" yProp="cu" />, {
        createNodeMock: (element) => (element.type === 'article' ? root : { getContext: () => null }),
      });
    });
    const theme = () => renderer.root.findByType('article').props['data-baselode-theme'];
    expect(theme()).toBe('baselode');
    const watcher = observers.find((observer) => observer.targets.includes(container));
    expect(watcher).toBeTruthy();
    container.classes = ['dark'];
    await act(async () => watcher.callback([]));
    expect(theme()).toBe('baselode-dark');
  });
});

describe('host theme provider', () => {
  const theme = (renderer, type = 'article') => renderer.root.findByType(type).props['data-baselode-theme'];

  it('sets dark for every untemplated widget on a light page', async () => {
    stubPage();
    const renderer = await render(
      <BaselodeToolUiThemeProvider theme="dark">
        <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" />
      </BaselodeToolUiThemeProvider>,
    );
    expect(theme(renderer)).toBe('baselode-dark');
    expect(renderer.root.findByType(PlotlyChart).props.layout.template.layout.paper_bgcolor).toBe('#1b1b1f');
  });

  it('sets the 3D background and the state cards too', async () => {
    stubPage();
    const scene = await render(
      <BaselodeToolUiThemeProvider theme="dark"><Baselode3DSceneToolUI id="scene" /></BaselodeToolUiThemeProvider>,
    );
    expect(theme(scene)).toBe('baselode-dark');
    expect(backgrounds.at(-1)).toBe('black');
    const state = await render(
      <BaselodeToolUiThemeProvider theme="dark"><BaselodeAssistantToolState state="running" /></BaselodeToolUiThemeProvider>,
    );
    expect(theme(state, 'section')).toBe('baselode-dark');
  });

  it('sets light on a dark page', async () => {
    stubPage({ html: ['dark'] });
    const renderer = await render(
      <BaselodeToolUiThemeProvider theme="light">
        <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" />
      </BaselodeToolUiThemeProvider>,
    );
    expect(theme(renderer)).toBe('baselode');
  });

  it('leaves an explicit template or background alone', async () => {
    stubPage();
    const chart = await render(
      <BaselodeToolUiThemeProvider theme="dark">
        <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" template="baselode" />
      </BaselodeToolUiThemeProvider>,
    );
    expect(theme(chart)).toBe('baselode');
    await render(
      <BaselodeToolUiThemeProvider theme="dark"><Baselode3DSceneToolUI id="scene" background="white" /></BaselodeToolUiThemeProvider>,
    );
    expect(backgrounds.at(-1)).toBe('white');
  });

  it("follows the page with 'auto', and the nearest provider wins", async () => {
    stubPage({ html: ['dark'] });
    const renderer = await render(
      <BaselodeToolUiThemeProvider theme="light">
        <BaselodeToolUiThemeProvider theme="auto">
          <BaselodeScatterPlotToolUI rows={ROWS} xProp="au" yProp="cu" />
        </BaselodeToolUiThemeProvider>
      </BaselodeToolUiThemeProvider>,
    );
    expect(theme(renderer)).toBe('baselode-dark');
  });

  it('wins over a dark container and observes nothing', async () => {
    const observers = [];
    vi.stubGlobal('MutationObserver', class {
      constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
      observe(target) { this.targets.push(target); }
      disconnect() { this.targets = []; }
    });
    stubPage();
    const container = { classes: ['dark'], parentElement: document.body, closest: () => container };
    container.classList = classList(container);
    const root = { classes: [], parentElement: container, closest: () => container };
    root.classList = classList(root);
    vi.resetModules();
    const { BaselodeScatterPlotToolUI: Scatter } = await import('../src/tool-ui/BaselodeScatterPlotToolUI.jsx');
    const { BaselodeToolUiThemeProvider: Provider } = await import('../src/tool-ui/hostTheme.js');
    let renderer;
    await act(async () => {
      renderer = createTestRenderer(
        <Provider theme="light"><Scatter rows={ROWS} xProp="au" yProp="cu" /></Provider>,
        { createNodeMock: (element) => (element.type === 'article' ? root : { getContext: () => null }) },
      );
    });
    expect(theme(renderer)).toBe('baselode');
    expect(observers.flatMap((observer) => observer.targets)).toHaveLength(0);
  });

  it('rejects an unknown theme', () => {
    expect(normalizeToolUiHostTheme(undefined)).toBe('auto');
    expect(normalizeToolUiHostTheme('dark')).toBe('dark');
    expect(() => normalizeToolUiHostTheme('baselode-dark')).toThrow(/use 'auto', 'light' or 'dark'/);
  });
});
