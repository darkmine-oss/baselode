/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';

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
