/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it, vi } from 'vitest';
import {
  createPlotlyDrawLifecycle,
  observePlotlyResize,
} from '../src/viz/plotlyDrawLifecycle.js';

function deferred() {
  let resolve;
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe('createPlotlyDrawLifecycle', () => {
  it('purges only after every tracked draw has settled', async () => {
    const lifecycle = createPlotlyDrawLifecycle();
    const firstDraw = deferred();
    const secondDraw = deferred();
    const plotly = { purge: vi.fn() };
    const epoch = lifecycle.begin();

    lifecycle.track(firstDraw.promise);
    lifecycle.track(secondDraw.promise);
    const purge = lifecycle.purgeWhenIdle({}, plotly, epoch);

    firstDraw.resolve();
    await Promise.resolve();
    expect(plotly.purge).not.toHaveBeenCalled();

    secondDraw.resolve();
    await purge;
    expect(plotly.purge).toHaveBeenCalledTimes(1);
  });

  it('does not let an older cleanup purge a successor render', async () => {
    const lifecycle = createPlotlyDrawLifecycle();
    const plotly = { purge: vi.fn() };
    const epoch = lifecycle.begin();

    lifecycle.track(Promise.resolve());
    const purge = lifecycle.purgeWhenIdle({}, plotly, epoch);
    lifecycle.begin();

    await purge;
    expect(plotly.purge).not.toHaveBeenCalled();
  });

  it('handles rejected draws before purging', async () => {
    const lifecycle = createPlotlyDrawLifecycle();
    const plotly = { purge: vi.fn() };
    const epoch = lifecycle.begin();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    lifecycle.track(Promise.reject(new Error('draw failed')));
    await lifecycle.purgeWhenIdle({}, plotly, epoch);

    expect(plotly.purge).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('tracks ResizeObserver relayouts before purging', async () => {
    const originalResizeObserver = globalThis.ResizeObserver;
    let notify;
    globalThis.ResizeObserver = class {
      constructor(callback) {
        notify = callback;
      }

      observe() {}

      disconnect() {}
    };

    try {
      const lifecycle = createPlotlyDrawLifecycle();
      const relayout = deferred();
      const target = { data: [{}], clientWidth: 320, clientHeight: 240 };
      const plotly = { relayout: vi.fn(() => relayout.promise), purge: vi.fn() };
      const epoch = lifecycle.begin();
      const disconnect = observePlotlyResize(target, plotly, lifecycle);

      notify();
      expect(plotly.relayout).toHaveBeenCalledWith(target, {
        width: 320,
        height: 240,
        autosize: false,
      });

      const purge = lifecycle.purgeWhenIdle(target, plotly, epoch);
      relayout.resolve();
      await purge;

      expect(plotly.purge).toHaveBeenCalledWith(target);
      disconnect();
    } finally {
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });
});

describe('Plotly WebGL context release', () => {
  function glContext() {
    let lost = false;
    const loseContext = vi.fn(() => { lost = true; });
    return { gl: { isContextLost: () => lost, getExtension: (n) => (n === 'WEBGL_lose_context' ? { loseContext } : null) }, loseContext };
  }

  function plotWith(...layers) {
    return { _fullLayout: { _glcanvas: { data: () => layers } } };
  }

  it('releases the contexts Plotly created, once each, after purging', async () => {
    const lifecycle = createPlotlyDrawLifecycle();
    const a = glContext();
    const b = glContext();
    // The pick canvas was never initialised: it has no regl and is not probed.
    const target = plotWith({ regl: { _gl: a.gl } }, { regl: { _gl: b.gl } }, { regl: { _gl: a.gl } }, {});
    const plotly = { purge: vi.fn(() => { expect(a.loseContext).not.toHaveBeenCalled(); }) };
    await lifecycle.purgeWhenIdle(target, plotly, lifecycle.begin());
    expect(plotly.purge).toHaveBeenCalledWith(target);
    expect(a.loseContext).toHaveBeenCalledTimes(1);
    expect(b.loseContext).toHaveBeenCalledTimes(1);
  });

  it('leaves a plot taken over by a newer render alone', async () => {
    const lifecycle = createPlotlyDrawLifecycle();
    const a = glContext();
    const owner = lifecycle.begin();
    lifecycle.begin();
    await lifecycle.purgeWhenIdle(plotWith({ regl: { _gl: a.gl } }), { purge: vi.fn() }, owner);
    expect(a.loseContext).not.toHaveBeenCalled();
  });

  it('purges plots without WebGL traces as before', async () => {
    const lifecycle = createPlotlyDrawLifecycle();
    const plotly = { purge: vi.fn() };
    await lifecycle.purgeWhenIdle({}, plotly, lifecycle.begin());
    expect(plotly.purge).toHaveBeenCalledTimes(1);
  });
});
