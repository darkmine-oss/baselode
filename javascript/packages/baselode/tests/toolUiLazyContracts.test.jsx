/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Component as ReactComponent } from 'react';
import { act, create as createTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('plotly.js-dist-min', () => ({
  default: { react: vi.fn(), purge: vi.fn(), Plots: { resize: vi.fn() } },
}));

// WebGL is unavailable here: stand in for the scene with a no-op object
// whose every method can be called.
vi.mock('../src/viz/baselode3dScene.js', () => ({
  default: class {
    constructor() {
      return new Proxy(this, { get: (target, key) => (key in target ? target[key] : () => {}) });
    }
  },
}));

import { BASELODE_TOOL_UI_CONTRACTS } from '../src/tool-ui/contracts.js';
import { Baselode3DSceneToolUI } from '../src/tool-ui/Baselode3DSceneToolUI.jsx';
import { BaselodeGeophysicsRasterToolUI } from '../src/tool-ui/BaselodeGeophysicsRasterToolUI.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function render(element) {
  let renderer;
  await act(async () => {
    renderer = createTestRenderer(element, { createNodeMock: () => ({ getContext: () => null }) });
  });
  return renderer;
}

describe('lazily loaded Tool UI contracts', () => {
  it('registers the 3D scene and raster through on-demand wrappers', () => {
    expect(BASELODE_TOOL_UI_CONTRACTS['3d-scene'].Component).not.toBe(Baselode3DSceneToolUI);
    expect(BASELODE_TOOL_UI_CONTRACTS['3d-scene'].Component.displayName)
      .toBe('Lazy(Baselode3DSceneToolUI)');
    expect(BASELODE_TOOL_UI_CONTRACTS['geophysics-raster'].Component.displayName)
      .toBe('Lazy(BaselodeGeophysicsRasterToolUI)');
  });

  it('renders the raster Tool UI with its props once loaded', async () => {
    const { Component } = BASELODE_TOOL_UI_CONTRACTS['geophysics-raster'];
    const raster = { data: [[[0, 10], [20, 30]]], transform: [25, 0, 0, 0, -25, 0] };
    const renderer = await render(<Component title="TMI" raster={raster} height={300} />);

    const rendered = renderer.root.findByType(BaselodeGeophysicsRasterToolUI);
    expect(rendered.props).toMatchObject({ title: 'TMI', raster, height: 300 });
  });

  it('renders the 3D scene Tool UI with its props once loaded', async () => {
    const { Component } = BASELODE_TOOL_UI_CONTRACTS['3d-scene'];
    const drillholes = [{ id: 'H1', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -10 }] }];
    const renderer = await render(<Component title="Holes" drillholes={drillholes} />);

    const rendered = renderer.root.findByType(Baselode3DSceneToolUI);
    expect(rendered.props).toMatchObject({ title: 'Holes', drillholes });
  });

  it('reserves the component height while the chunk loads', async () => {
    // A fresh module copy, so the lazy component has not resolved yet.
    vi.resetModules();
    const { LazyBaselode3DSceneToolUI: Component } = await import('../src/tool-ui/lazyToolUi.jsx');
    let renderer;
    act(() => {
      renderer = createTestRenderer(<Component height={410} />);
    });
    const placeholder = renderer.root.findByProps({ 'aria-busy': 'true' });
    expect(placeholder.props.style).toEqual({ minHeight: 410 });
    act(() => renderer.update(<Component height={120} />));
    expect(renderer.root.findByProps({ 'aria-busy': 'true' }).props.style)
      .toEqual({ minHeight: 320 });
    act(() => renderer.unmount());
  });

  it('retries a failed chunk import on the next render', async () => {
    const { lazyToolUi } = await import('../src/tool-ui/lazyToolUi.jsx');
    function Loaded({ label }) {
      return <p>{label}</p>;
    }
    const load = vi.fn()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValue({ Loaded });
    const Lazy = lazyToolUi(load, 'Loaded', 100);
    class Boundary extends ReactComponent {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }

      static getDerivedStateFromError(error) {
        return { error };
      }

      render() {
        return this.state.error ? <p>failed</p> : this.props.children;
      }
    }
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = await render(<Boundary><Lazy label="one" /></Boundary>);
    expect(first.root.findByType('p').children).toEqual(['failed']);

    // A new result mounts a fresh boundary: the import is attempted again.
    const second = await render(<Boundary><Lazy label="two" /></Boundary>);
    expect(second.root.findByType(Loaded).props.label).toBe('two');
    expect(load).toHaveBeenCalledTimes(2);

    // A successful load is reused.
    await render(<Lazy label="three" />);
    expect(load).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });
});
