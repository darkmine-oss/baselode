/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import Plotly from 'plotly.js-dist-min';
import { createPlotlyDrawLifecycle, observePlotlyResize } from './plotlyDrawLifecycle.js';

/**
 * Draw a Plotly figure into a container and keep it up to date: redraws with
 * `Plotly.react` when the data, layout, height or mode-bar setting changes,
 * follows the container's size, and purges the plot once any draw in flight
 * has settled when the component unmounts.
 *
 * @param {{ current: HTMLElement|null }} containerRef
 * @param {{ data?: Array<object>, layout?: object, height: number, displayModeBar?: boolean|'hover', config?: object }} figure
 *   `config`: extra Plotly config (e.g. mode-bar buttons); keep it stable across renders.
 */
const PLOTLY_EVENTS = ['plotly_click', 'plotly_selected', 'plotly_deselect'];

/**
 * Bind *dispatchers* to the chart's Plotly events. Idempotent: each
 * dispatcher is removed before it is added, so rebinding after every draw
 * keeps exactly one copy (Plotly.purge drops them with the chart).
 */
function bindPlotlyEvents(container, dispatchers) {
  if (typeof container?.on !== 'function') return;
  for (const name of PLOTLY_EVENTS) {
    container.removeListener?.(name, dispatchers[name]);
    container.on(name, dispatchers[name]);
  }
}

export function usePlotlyChart(containerRef, { data, layout, height, displayModeBar, config, events }) {
  const lifecycleRef = useRef(null);
  if (!lifecycleRef.current) {
    lifecycleRef.current = createPlotlyDrawLifecycle();
  }
  // Optional Plotly event handlers ({ plotly_click, ... }); the latest ones
  // are called through stable dispatchers, so changing them never redraws.
  const eventsRef = useRef(events);
  // Set after commit, so an abandoned render never changes the handlers.
  (typeof document === 'undefined' ? useEffect : useLayoutEffect)(() => {
    eventsRef.current = events;
  });
  const dispatchersRef = useRef(null);
  if (!dispatchersRef.current) {
    dispatchersRef.current = Object.fromEntries(PLOTLY_EVENTS.map((name) => [
      name,
      (eventData) => eventsRef.current?.[name]?.(eventData),
    ]));
  }
  const wantsEvents = Boolean(events);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    const plotEpoch = lifecycleRef.current.begin();
    try {
      const drawn = Plotly.react(
        container,
        data || [],
        { autosize: true, ...layout, height },
        { ...config, responsive: false, displayModeBar },
      );
      lifecycleRef.current.track(drawn);
      if (wantsEvents) {
        Promise.resolve(drawn)
          .then(() => bindPlotlyEvents(container, dispatchersRef.current))
          .catch(() => {});
      }
    } catch (error) {
      console.warn('Plot render error', error);
    }
    return () => {
      lifecycleRef.current.purgeWhenIdle(container, Plotly, plotEpoch);
    };
  }, [data, layout, height, displayModeBar, config, wantsEvents]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    return observePlotlyResize(container, Plotly, lifecycleRef.current);
  }, []);
}
