/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useEffect, useRef } from 'react';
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
export function usePlotlyChart(containerRef, { data, layout, height, displayModeBar, config }) {
  const lifecycleRef = useRef(null);
  if (!lifecycleRef.current) {
    lifecycleRef.current = createPlotlyDrawLifecycle();
  }

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    const plotEpoch = lifecycleRef.current.begin();
    try {
      lifecycleRef.current.track(Plotly.react(
        container,
        data || [],
        { autosize: true, ...layout, height },
        { ...config, responsive: false, displayModeBar },
      ));
    } catch (error) {
      console.warn('Plot render error', error);
    }
    return () => {
      lifecycleRef.current.purgeWhenIdle(container, Plotly, plotEpoch);
    };
  }, [data, layout, height, displayModeBar, config]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    return observePlotlyResize(container, Plotly, lifecycleRef.current);
  }, []);
}
