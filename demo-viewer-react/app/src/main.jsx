/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { setBaselodeMapLibre } from 'baselode/tool-ui';
import App from './App';
import './index.css';

// maplibre-gl 6 loads its worker from a file beside its own module, which a
// bundler moves; every MapLibre map in the app (the home page's and the
// collar map Tool UI) needs to be told where the worker is.
maplibregl.setWorkerUrl(maplibreWorkerUrl);
setBaselodeMapLibre(maplibregl);

// Inter and Lexend from baselode-style, except on the strip-log snapshot route
// (?capture=1): its committed baselines were captured with the chart
// template's fallback font, and loading Inter would shift every plot.
if (new URLSearchParams(window.location.search).get('capture') !== '1') {
  import('baselode-style/fonts.css');
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
