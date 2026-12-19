/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useRef } from 'react';
import { usePlotlyChart } from '../viz/usePlotlyChart.js';

/**
 * Thin React wrapper that mounts / updates / unmounts a Plotly figure
 * from a (data, layout) pair.  Shared between the analytics tool-UI
 * components so each one stays small.
 *
 * @param {{ data: Array<Object>, layout: Object, height?: number, showModeBar?: boolean, style?: Object }} props
 */
export function PlotlyChart({ data, layout, height = 480, showModeBar = false, style, config, events }) {
  const containerRef = useRef(null);
  usePlotlyChart(containerRef, { data, layout, height, displayModeBar: showModeBar, config, events });

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: `${height}px`, ...(style || {}) }}
    />
  );
}
